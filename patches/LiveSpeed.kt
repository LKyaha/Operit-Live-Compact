package com.ai.assistance.operit.api.chat

import kotlinx.coroutines.flow.MutableStateFlow

/** Ephemeral numbers only. No prompt, response or model identifier is retained. */
internal class LiveSpeed private constructor(
    private val chat: String, private val streaming: Boolean,
    private val now: () -> Long, private val serial: Long, private val continuation: Boolean
) {
    data class Rates(val serial: Long, val p: Double? = null, val d: Double? = null,
        val sourceP: String = "等待数据", val sourceD: String = "等待数据")
    data class Entry(val number: Long, val continuation: Boolean, val rates: Rates, val waitMs: Long?)
    data class Stats(val count: Long = 0, val recent: List<Entry> = emptyList()) {
        private fun mean(values: List<Double>) = values.takeIf { it.isNotEmpty() }?.average()
        val meanP get() = mean(recent.mapNotNull { it.rates.p })
        val meanD get() = mean(recent.mapNotNull { it.rates.d })
        val ttft get() = recent.firstOrNull()?.waitMs
    }
    companion object {
        fun display(value: Double?, compact: Boolean): String {
            val empty = if (compact) "" else "0"
            if (value == null || !value.isFinite() || value <= 0) return empty
            val kilo = compact && value >= 1000
            val n = if (kilo) value / 1000 else value
            val text = String.format(java.util.Locale.ROOT, "%.1f", n).removeSuffix(".0")
            return if (text == "0") empty else if (kilo) text + "K" else text
        }

        val history = MutableStateFlow<Map<String, Stats>>(emptyMap())
        @Synchronized private fun complete(chat: String, id: Long, continuation: Boolean, waitMs: Long?) {
            val r = rates.value[chat]?.takeIf { it.serial == id } ?: return
            val h = history.value[chat] ?: Stats()
            if (h.recent.firstOrNull()?.rates?.serial == id) return
            val next = Entry(h.count + 1, continuation, r, waitMs)
            history.value = history.value + (chat to Stats(next.number, listOf(next) + h.recent.take(4)))
        }
        // Keep the ring independent of request counters and completed-request averages.
        data class Ring(val p: Double? = null, val d: Double? = null)
        private val retained = mutableMapOf<String, Ring>()
        @Synchronized fun ring(chat: String?) = retained[chat] ?: Ring()
        val rates = MutableStateFlow<Map<String, Rates>>(emptyMap())
        private var serialNumber = 0L
        @Synchronized fun start(chat: String?, stream: Boolean, continuation: Boolean = false, clock: () -> Long = { android.os.SystemClock.elapsedRealtime() }): LiveSpeed? {
            if (chat.isNullOrBlank()) return null
            val id = ++serialNumber
            val map = (rates.value - chat).toMutableMap()
            if (map.size >= 64) {
                val oldest = map.keys.first()
                map.remove(oldest)
                retained.remove(oldest)
                history.value = history.value - oldest
            }
            map[chat] = Rates(id)
            rates.value = map
            return LiveSpeed(chat, stream, clock, id, continuation)
        }
        @Synchronized private fun put(chat: String, r: Rates) {
            if (rates.value[chat]?.serial != r.serial) return
            rates.value = rates.value + (chat to r)
            val old = ring(chat)
            retained[chat] = Ring(
                r.p?.takeIf { it.isFinite() && it >= 0.05 } ?: old.p,
                r.d?.takeIf { it.isFinite() && it >= 0.05 } ?: old.d
            )
        }
    }

    class Counter(val meter: LiveSpeed?, val next: suspend (Long, Long, Long) -> Unit) :
        suspend (Long, Long, Long) -> Unit {
        override suspend fun invoke(input: Long, cached: Long, output: Long) {
            meter?.input(input, cached)
            next(input, cached, output)
        }
    }

    private var finished = false
    private var begin = now()
    private var first = -1L
    private var last = -1L
    private var shown = -1L
    private var uncached = 0L
    private var units = 0L
    private var serverP: Double? = null
    private var serverD: Double? = null
    private var usageP: Double? = null
    private var usageD: Double? = null
    private var usageWaitMs: Long? = null
    private var usageTokens: Long? = null

    private var measuredInput: Long? = null
    private var packetStart = -1L
    private var packetEnd = -1L
    private data class Arrival(val time: Long, val events: Long, val estimate: Double, val batches: Long)
    private val arrivals = java.util.ArrayDeque<Arrival>()

    // A speculative decoder or relay can emit several tokens in a single delta.
    // Keep numeric prefix sums only, never the generated text. Use event counts
    // on unbatched streams where every delta already represents one token.
    private val runs = Regex("""[一-鿿]+|[a-zA-Z]+|[0-9]|\s+|[^一-鿿a-zA-Z0-9\s]""")
    private fun estimate(text: String): Double {
        if (text.length <= 1) return 1.0
        var count = 0.0
        for (run in runs.findAll(text)) {
            val n = run.range.last - run.range.first + 1
            count += when (text[run.range.first]) {
                in '一'..'鿿' -> if (n == 2) 1.34 else maxOf(1.0, n * 0.74)
                in 'a'..'z', in 'A'..'Z' -> maxOf(1.0, n / 6.0)
                ' ', '\t', '\n', '\r' -> if (n > 1 || text[run.range.first] != ' ') 1.0 else 0.0
                else -> 1.0
            }
        }
        return maxOf(1.0, count)
    }

    @Synchronized fun packet(text: String = "") {
        if (finished || !streaming) return
        val t = now()
        if (packetStart < 0) packetStart = t
        packetEnd = t
        val prev = arrivals.peekLast()
        val size = estimate(text)
        // A single long word can be one token. Look for repeated evidence of
        // merged pieces before switching away from the single-token path.
        arrivals.addLast(Arrival(t, (prev?.events ?: 0L) + 1, (prev?.estimate ?: 0.0) + size,
            (prev?.batches ?: 0L) + if (size >= 2.0 && (text.length >= 5 || text.any { it !in '一'..'鿿' })) 1L else 0L))
        while (arrivals.size > 1 && (arrivals.first.time < t - 5000 || arrivals.size > 65536)) arrivals.removeFirst()
        if (shown < 0 || t - shown >= 250) {
            shown = t
            publish()
        }
    }

    @Synchronized fun requestSent() {
        if (!finished && first < 0 && packetStart < 0) begin = now()
    }
    @Synchronized fun usage(p: Double, d: Double, seconds: Double, tokens: Long, duration: Double,
                            prompt: Long = -1, cached: Long = -1) {
        if (finished) return
        if (prompt >= 0 && cached in 0L..prompt) measuredInput = prompt - cached
        if (p.isFinite() && p > 0) usageP = p
        if (tokens > 0) usageTokens = tokens
        if (d.isFinite() && d > 0) usageD = d
        else if (tokens > 0 && duration.isFinite() && duration > 0) usageD = tokens / duration
        if (seconds.isFinite() && seconds >= 0) usageWaitMs = (seconds * 1000 + 0.5).toLong()
        publish()
    }
    // Some servers stream cumulative counts and elapsed milliseconds. Only
    // use a five-second label if we actually have the matching interval.
    private class Progress {
        val points = java.util.ArrayDeque<Pair<Double,Double>>()
        var speed: Double? = null
        var estimated = false
        fun add(ms: Double, count: Double) {
            if (!ms.isFinite() || !count.isFinite() || ms <= 0 || count <= 0) return
            val prev = points.peekLast()
            if (prev != null && (ms <= prev.first || count < prev.second)) return
            if (prev == null) points.add(0.0 to 0.0)
            points.add(ms to count)
            while (points.size > 2 && points.first.first < ms - 5000.0) {
                val older = points.removeFirst()
                if (points.first.first > ms - 5000.0) {
                    points.addFirst(older)
                    break
                }
            }
            while (points.size > 6000) points.removeFirst()
            val start = points.first
            speed = null
            estimated = false
            val edge = ms - 5000.0
            if (start.first == edge) {
                speed = (count - start.second)/5.0
            } else if (start.first < edge && points.size >= 3) {
                val iterator = points.iterator()
                iterator.next()
                val next = iterator.next()
                val gap = next.first - start.first
                // No interpolation across long silences or a single final report.
                if (gap <= 1000.0 && next.first > edge) {
                    val atEdge = start.second + (next.second-start.second)*((edge-start.first)/gap)
                    speed = (count-atEdge)/5.0
                    estimated = true
                }
            }
        }
    }
    private var promptProgress = Progress()
    private var decodeProgress = Progress()
    private val samples = java.util.ArrayDeque<Pair<Long,Long>>()

    @Synchronized fun restart() {
        if (finished) return
        begin = now()
        first = -1L
        last = -1L
        shown = -1L
        uncached = 0L
        units = 0L
        serverP = null
        serverD = null
        usageP = null
        usageD = null
        usageWaitMs = null
        usageTokens = null
        measuredInput = null
        promptProgress = Progress()
        decodeProgress = Progress()
        samples.clear()
        packetStart = -1L
        packetEnd = -1L
        arrivals.clear()
        put(chat, Rates(serial))
    }
    @Synchronized fun input(input: Long, cached: Long) {
        if (finished) return
        uncached = (input.coerceAtLeast(0) - cached.coerceAtLeast(0)).coerceAtLeast(0)
    }
    @Synchronized fun timings(p: Double, d: Double, dMs: Double, pMs: Double = 0.0, pCount: Double = 0.0, dCount: Double = 0.0) {
        if (finished) return
        promptProgress.add(pMs,pCount)
        decodeProgress.add(dMs,dCount)
        if (p.isFinite() && p > 0) serverP = p
        if (d.isFinite() && d > 0) {
            serverD = d
        }
        if (first < 0) publish()
    }
    @Synchronized fun chunk(text: String) {
        if (finished) return
        if (!streaming || text.isEmpty() || packetStart >= 0) return
        val t = now()
        if (first < 0) first = t
        last = t
        // Quarter-token units, only used until measured usage arrives.
        units += text.length.toLong() + 2L * text.count { it.code in 0x4E00..0x9FFF }
        if (samples.peekLast()?.first == t) samples.removeLast()
        samples.addLast(t to units)
        while (samples.size > 1 && samples.first.first < t - 5000) samples.removeFirst()
        if (shown < 0 || t - shown >= 250) {
            shown = t
            publish()
        }
    }
    @Synchronized fun finish(input: Long, cached: Long, output: Long) {
        if (finished) return
        input(input,cached)
        finished = true
        publish()
        val start = if (packetStart >= 0) packetStart else first
        complete(chat, serial, continuation, (start - begin).takeIf { start >= 0 && it >= 0 } ?: usageWaitMs)
    }
    private fun publish() {
        val start = if (packetStart >= 0) packetStart else first
        val ttft = start - begin
        val prefill = measuredInput ?: uncached
        val p = usageP ?: promptProgress.speed ?: serverP ?: if (start >= 0 && ttft > 0 && prefill > 0) prefill * 1000.0 / ttft else null
        val base = samples.peekFirst()
        val span = last - (base?.first ?: last)
        val scale = 0.25
        val rolling = if (base != null && span >= 100 && units > base.second)
            (units-base.second)*scale*1000.0/span else null
        val elapsed = if (packetStart >= 0) packetEnd - packetStart else last - first
        val live = arrivals.peekFirst()?.let { baseEvent ->
            val end = arrivals.last
            val ms = end.time - baseEvent.time
            val events = end.events - baseEvent.events
            val batched = end.batches - baseEvent.batches
            val tokens = if (batched >= 0.08 * events || end.estimate - baseEvent.estimate >= 3 * events)
                end.estimate - baseEvent.estimate else events.toDouble()
            if (ms >= 250) tokens * 1000.0 / ms else null
        }
        val measured = usageTokens?.takeIf { it > 1 && elapsed >= 100 }?.let { (it - 1) * 1000.0 / elapsed }
        val useServer = usageD != null || serverD != null
        val d = usageD ?: decodeProgress.speed ?: serverD ?: measured ?: live ?: rolling
        put(chat, Rates(serial, p, d,
            when {
                usageP != null -> "服务端整段均速"
                promptProgress.speed != null -> if (promptProgress.estimated) "估算 · 最近 5 秒插值" else "服务端最近 5 秒"
                serverP != null -> "服务端整段均速"
                p != null -> "估算 · 未缓存输入 ÷ 首段等待，含网络和排队"
                else -> "暂无预填充计时"
            },
            when {
                usageD != null -> "服务端整段均速"
                decodeProgress.speed != null -> if (decodeProgress.estimated) "估算 · 最近 5 秒插值" else "服务端最近 5 秒"
                useServer -> "服务端整段均速"
                measured != null -> "服务端计数"
                live != null -> "估算 · 最近 5 秒流式输出"
                d != null -> "估算 · 最近 " + (span/1000.0) + " 秒接收均速"
                else -> "暂无连续输出计时"
            }))
    }
}
