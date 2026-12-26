import com.ai.assistance.operit.api.chat.LiveSpeed
import kotlinx.coroutines.runBlocking
fun main()=runBlocking {
    for ((rate, label) in listOf(null to "", 0.0 to "", Double.NaN to "", 29.0 to "29",
        29.3 to "29.3", 999.0 to "999", 1000.0 to "1K", 2000.0 to "2K", 2356.0 to "2.4K")) {
        check(LiveSpeed.display(rate, true) == label)
    }
    check(LiveSpeed.display(null, false) == "0")
    check(LiveSpeed.display(2365.0, false) == "2365")
    var t=0L
    val a=LiveSpeed.start("a",true){t}!!
    var called=false
    val callback:suspend (Long,Long,Long)->Unit=LiveSpeed.Counter(a){_,_,_->called=true}
    callback(1000,200,0)
    check(called)
    t=2000
    a.chunk("xxxx")
    for(i in 1..100) { t+=100; a.chunk("x".repeat(if(i<=50) 4 else 8)) }
    a.finish(1000,200,151)
    val r=LiveSpeed.rates.value.getValue("a")
    println(r)
    check(r.p==400.0 && r.d==20.0)
    val b=LiveSpeed.start("b",false){t}!!
    b.finish(20,0,100)
    check(LiveSpeed.rates.value.getValue("b").d==null)
    val b2=LiveSpeed.start("b",false){t}!!
    b2.timings(200.0,33.0,1000.0)
    b2.finish(20,0,100)
    check(LiveSpeed.rates.value.getValue("b").d==33.0)
    val c=LiveSpeed.start("a",true){t}!!
    a.finish(1000,0,90)
    check(LiveSpeed.rates.value.getValue("a").d==null)
    t+=500
    c.chunk("hello")
    c.finish(20,20,1)
    check(LiveSpeed.rates.value.getValue("a").p==null)
    check(LiveSpeed.ring("a") == LiveSpeed.Companion.Ring(400.0,20.0))
    check(LiveSpeed.ring("missing").p == null)
    val oneSide=LiveSpeed.start("a",true){t}!!
    oneSide.usage(555.0,0.0,0.0,0,0.0)
    check(LiveSpeed.ring("a").p == 555.0 && LiveSpeed.ring("a").d == 20.0)
    oneSide.restart()
    check(LiveSpeed.ring("a").p == 555.0 && LiveSpeed.ring("a").d == 20.0)
    val retry=LiveSpeed.start("a",true){t}!!; retry.restart()
    retry.timings(100.0,10.0,2000.0,2000.0,200.0,20.0)
    retry.timings(200.0,20.0,7000.0,7000.0,1400.0,140.0)
    retry.finish(1400,0,140)
    val measured=LiveSpeed.rates.value.getValue("a")
    check(measured.p==240.0 && measured.d==24.0)
    println(measured)
    val stats=LiveSpeed.history.value.getValue("a")
    check(stats.count==3L && stats.meanP==320.0 && stats.meanD==22.0)
    repeat(8){ LiveSpeed.start("a",false,true){t}!!.finish(0,0,0) }
    val history=LiveSpeed.history.value.getValue("a")
    check(history.count==11L && history.recent.size==5 && history.recent.all{it.continuation} && history.meanP==null && history.meanD==null)
    check(LiveSpeed.history.value.getValue("b").count==2L)
    // Stopping a second time must not rewrite the visible result.
    val stable=LiveSpeed.start("completed",true){t}!!
    t+=1000; stable.chunk("abcd")
    t+=1000; stable.chunk("efgh")
    stable.finish(1000,0,2)
    val snapshot=LiveSpeed.rates.value.getValue("completed")
    stable.finish(9999,0,500)
    stable.chunk("late")
    println("Late callback preserved="+(LiveSpeed.rates.value.getValue("completed")==snapshot))
    // Real server timings rarely line up at an exact five-second boundary.
    val uneven=LiveSpeed.start("irregular",true){t}!!
    uneven.timings(100.0,10.0,1900.0,1900.0,190.0,19.0)
    uneven.timings(100.0,10.0,2100.0,2100.0,210.0,21.0)
    uneven.timings(1200.0/7,120.0/7,7000.0,7000.0,1200.0,120.0)
    uneven.finish(1200,0,120)
    val ir=LiveSpeed.rates.value.getValue("irregular")
    println("Irregular: $ir")
    check(LiveSpeed.rates.value.getValue("completed")==snapshot)
    check(ir.p==200.0 && ir.d==20.0)
    val om=LiveSpeed.start("om",true){t}!!
    t+=500; om.chunk("中")
    repeat(100){t+=100;om.chunk("中文中文")}
    om.usage(2300.0,30.0,0.41,300,10.0)
    om.finish(2500,0,600)
    check(LiveSpeed.history.value.getValue("om").let { it.ttft==500L && it.meanP==2300.0 && it.meanD==30.0 })
    for(i in 1..5) {
        val req=LiveSpeed.start("om",true){t}!!
        req.usage(i*100.0,0.0,i/10.0,i*10L,1.0)
        req.finish(0,0,0)
    }
    check(LiveSpeed.history.value.getValue("om").let { it.ttft==500L && it.meanP==300.0 && it.meanD==30.0 })
    val plain=LiveSpeed.start("plain",true){t}!!
    plain.chunk("开"); t+=2000; plain.chunk("结束")
    plain.usage(0.0,0.0,Double.NaN,61,0.0)
    plain.finish(0,0,122)
    check(LiveSpeed.rates.value.getValue("plain").d==30.0)
    // Phone through Magpie. Deliberately feed a doubled app counter and batched UI.
    for ((tokens, wait, span) in listOf(Triple(480,240,2370), Triple(1024,410,5690), Triple(2048,620,10390))) {
        val id="magpie$tokens"
        val m=LiveSpeed.start(id,true){t}!!
        t+=wait
        m.packet()
        val start=t
        for (i in 1..100) {
            t=start+i*span/100
            m.packet()
            m.chunk("应用层包装")
        }
        check(LiveSpeed.rates.value.getValue(id).d!=null)
        m.usage(Double.NaN,Double.NaN,Double.NaN,tokens.toLong(),Double.NaN)
        m.finish(1000,0,tokens*2L)
        val record=LiveSpeed.history.value.getValue(id)
        check(record.ttft==wait.toLong())
        check(record.meanD==(tokens-1)*1000.0/span)
        val engine=mapOf(480 to 199.66,1024 to 176.39,2048 to 194.77).getValue(tokens)
        check(kotlin.math.abs(record.meanD!!/engine-1)<0.02)
    }
    val cached=LiveSpeed.start("cached",true){t}!!
    t+=1370
    cached.requestSent()
    t+=182
    cached.packet()
    t+=4703
    cached.packet()
    cached.usage(Double.NaN,Double.NaN,Double.NaN,768,Double.NaN,4143,4128)
    cached.finish(4143,0,768)
    val cStats=LiveSpeed.history.value.getValue("cached")
    check(cStats.ttft==182L && cStats.meanP==15000.0/182)
    // The same number of network events may carry very different token counts.
    fun replay(id: String, piece: String): Double {
        val meter = LiveSpeed.start(id, true){t}!!
        repeat(101) { t += 50; meter.packet(piece) }
        val live = LiveSpeed.ring(id).d!!
        meter.usage(Double.NaN,Double.NaN,Double.NaN,401,Double.NaN)
        meter.finish(100,0,900)
        check(LiveSpeed.history.value.getValue(id).meanD == 80.0)
        return live
    }
    check(replay("single", "我们") == 20.0)
    check(replay("merged", "风起，雨落。") in 90.0..110.0)
    check(replay("words", " a quiet day") == 60.0)
    val rolling = LiveSpeed.start("rolling",true){t}!!
    repeat(101) { t+=50; rolling.packet("风起，雨落。") }
    repeat(101) { t+=50; rolling.packet("我") }
    check(LiveSpeed.ring("rolling").d == 20.0)
    rolling.restart()
    repeat(21) { t+=50; rolling.packet("我们") }
    check(LiveSpeed.ring("rolling").d == 20.0)
    rolling.timings(0.0,45.0,0.0)
    t+=500
    rolling.packet("文字，标点。")
    check(LiveSpeed.ring("rolling").d == 45.0)
    println("OK")
}
