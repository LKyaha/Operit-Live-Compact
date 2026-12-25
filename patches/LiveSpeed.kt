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
    data class Stats(val count: Long = 0, val sumP: Double = 0.0, val nP: Long = 0,
        val sumD: Double = 0.0, val nD: Long = 0, val recent: List<Entry> = emptyList()) {
        val meanP get() = if (nP > 0) sumP/nP else null
        val meanD get() = if (nD > 0) sumD/nD else null
    }
    companion object {
        val history = MutableStateFlow<Map<String, Stats>>(emptyMap())
        @Synchronized private fun complete(chat: String, id: Long, continuation: Boolean, waitMs: Long?) {
            val r = rates.value[chat]?.takeIf { it.serial == id } ?: return
            val h = history.value[chat] ?: Stats()
            if (h.recent.firstOrNull()?.rates?.serial == id) return
            val next = Entry(h.count + 1, continuation, r, waitMs)
            history.value = history.value + (chat to Stats(next.number,
                h.sumP + (r.p ?: 0.0), h.nP + (if (r.p == null) 0 else 1),
                h.sumD + (r.d ?: 0.0), h.nD + (if (r.d == null) 0 else 1),
                listOf(next) + h.recent.take(4)))
        }
        val rates = MutableStateFlow<Map<String, Rates>>(emptyMap())
        private var serialNumber = 0L
        @Synchronized fun start(chat: String?, stream: Boolean, continuation: Boolean = false, clock: () -> Long = { android.os.SystemClock.elapsedRealtime() }): LiveSpeed? {
            if (chat.isNullOrBlank()) return null
            val id = ++serialNumber
            val map = (rates.value - chat).toMutableMap()
            if (map.size >= 64) {
                val oldest = map.keys.first()
                map.remove(oldest)
                history.value = history.value - oldest
            }
            map[chat] = Rates(id)
            rates.value = map
            return LiveSpeed(chat, stream, clock, id, continuation)
        }
        @Synchronized private fun put(chat: String, r: Rates) {
            if (rates.value[chat]?.serial == r.serial) rates.value = rates.value + (chat to r)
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
    private var serverLong = false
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
        promptProgress = Progress()
        decodeProgress = Progress()
        samples.clear()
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
            serverLong = !dMs.isFinite() || dMs > 5000 || dMs <= 0
        }
        if (first < 0) publish(0)
    }
    @Synchronized fun chunk(text: String) {
        if (finished) return
        if (!streaming || text.isEmpty()) return
        val t = now()
        if (first < 0) first = t
        last = t
        // Same weights as ChatUtils, without rounding each short chunk to zero.
        units += text.length.toLong() + 5L * text.count { it.code in 0x4E00..0x9FFF }
        if (samples.peekLast()?.first == t) samples.removeLast()
        samples.addLast(t to units)
        while (samples.size > 1 && samples.first.first < t - 5000) samples.removeFirst()
        if (shown < 0 || t - shown >= 250) {
            shown = t
            publish(0)
        }
    }
    @Synchronized fun finish(input: Long, cached: Long, output: Long) {
        if (finished) return
        input(input,cached)
        finished = true
        publish(output)
        complete(chat, serial, continuation, (first - begin).takeIf { first >= 0 && it >= 0 })
    }
    private fun publish(output: Long) {
        val ttft = first - begin
        val p = promptProgress.speed ?: serverP ?: if (first >= 0 && ttft > 0 && uncached > 0) uncached * 1000.0 / ttft else null
        val base = samples.peekFirst()
        val span = last - (base?.first ?: last)
        val scale = if (output > 0 && units > 0) output.toDouble()/units else 0.25
        val rolling = if (base != null && span >= 100 && units > base.second)
            (units-base.second)*scale*1000.0/span else null
        val useServer = serverD != null && (!serverLong || rolling == null)
        val d = decodeProgress.speed ?: if (useServer) serverD else rolling
        put(chat, Rates(serial, p, d,
            when {
                promptProgress.speed != null -> if (promptProgress.estimated) "估算 · 最近 5 秒插值" else "服务端最近 5 秒"
                serverP != null -> "服务端整段均速"
                p != null -> "估算 · 未缓存输入 ÷ 首段等待，含网络和排队"
                else -> "暂无预填充计时"
            },
            when {
                decodeProgress.speed != null -> if (decodeProgress.estimated) "估算 · 最近 5 秒插值" else "服务端最近 5 秒"
                useServer -> "服务端整段均速"
                d != null -> "估算 · 最近 " + (span/1000.0) + " 秒接收均速"
                else -> "暂无连续输出计时"
            }))
    }
}
