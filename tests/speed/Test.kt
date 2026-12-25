import com.ai.assistance.operit.api.chat.LiveSpeed
import kotlinx.coroutines.runBlocking
fun main()=runBlocking {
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
    val retry=LiveSpeed.start("a",true){t}!!; retry.restart()
    retry.timings(100.0,10.0,2000.0,2000.0,200.0,20.0)
    retry.timings(200.0,20.0,7000.0,7000.0,1400.0,140.0)
    retry.finish(1400,0,140)
    val measured=LiveSpeed.rates.value.getValue("a")
    check(measured.p==240.0 && measured.d==24.0)
    println(measured)
    val stats=LiveSpeed.history.value.getValue("a")
    check(stats.count==3L && stats.nP==2L && stats.nD==2L && stats.meanP==320.0 && stats.meanD==22.0)
    repeat(8){ LiveSpeed.start("a",false,true){t}!!.finish(0,0,0) }
    val history=LiveSpeed.history.value.getValue("a")
    check(history.count==11L && history.recent.size==5 && history.recent.all{it.continuation} && history.meanP==320.0)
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
    println("OK")
}
