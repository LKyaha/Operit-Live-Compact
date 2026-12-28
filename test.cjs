"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const temp = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"lc-test-"));
let nativeSummary,send,estimate,reply,chat="chat_A",calls=0;
global.ToolPkg = {
    getConfigDir:()=>temp,
    registerSummaryGenerateHook(d){nativeSummary=d.function},
    registerPromptFinalizeHook(d){send=d.function},
    registerPromptEstimateFinalizeHook(d){estimate=d.function}
};
global.getChatId=()=>chat;
global.complete=data=>{reply=data};
global.Tools={Files:{
    mkdir:async d=>fs.mkdirSync(d,{recursive:true}),
    exists:async p=>({exists:fs.existsSync(p)}),
    write:async(p,s)=>fs.writeFileSync(p,s),
    read:async p=>({content:fs.readFileSync(p,"utf8")}),
    list:async d=>({entries:fs.readdirSync(d).map(name=>({name}))})
},Chat:{call:async o=>{
    calls++; assert.equal(o.functionType,"SUMMARY");
    return {text:"模型阶段摘要",finishReason:"stop"};
}}};
const entry = require("./main.js");
entry.registerToolPkg();
// Android resolves registered callbacks by exported function identity.
for (const fn of [send,estimate,nativeSummary]) {
    assert.equal(typeof fn,"function");
    assert(Object.values(entry).includes(fn), "unexported Android hook: "+fn.name);
}
const tool = require("./recall.js").context;
const user = content=>({kind:"USER",content});
const result = content=>({kind:"TOOL_RESULT",toolName:"read",metadata:{id:"x"},content});
const answer=content=>({kind:"ASSISTANT",content});
const xml = (s,tag="tool_result_a2_B")=>'<'+tag+' name="read" status="success"><content>'+s+'</content></'+tag+'>';
const body="x".repeat(1023)+"🐾"+"a".repeat(10000)+"MIDDLE"+"z".repeat(1000);
const long=xml(body), fail=long.replace("success","error");
const h = [{kind:"SYSTEM",content:"rules"},user("first"),{kind:"TOOL_CALL",content:"read"},result(long+"\n"+fail),result(xml("中".repeat(8000),"tool_result")),user("second"),result(long),user("third"),result(long),user("now")];
const payload={chatId:chat,stage:"before_send_to_model",functionType:"CHAT",rawInput:"now",preparedHistory:h};
const invoke=(overrides={},fn=send)=>fn({eventName:payload.stage,eventPayload:{...payload,...overrides}});
async function run(){
    {
        const a=require("./archive.js");
        const data=JSON.stringify({unit:"kg",table:Array(220).fill({amount:13,region:"A"})});
        const update=data.replace("13","9007199254740993");
        const protect=require("./evidence.js").protectedTables;
        const batch=[{kind:"TOOL_CALL",content:"read"},result(xml(data))];
        assert(protect(batch,()=>20,4096).has(1));
        assert.equal(protect(batch,()=>999,4096).size,0);
        assert.equal(protect(batch.slice(1),()=>20,4096).size,0);
        const older=await a.save("tables","tool",data);
        const newer=await a.save("tables","tool",JSON.stringify({success:true,data:update}));
        const report=await a.recall("tables",{action:"read",id:newer,previous_id:older,query:"9007199254740993"});
        assert(report.evidence.text.includes("9007199254740993"));
        assert.equal(report.evidence.source,"stdout");
        assert(report.comparison.items[0].line.includes("9007199254740993"));
        assert(report.comparison.items[0].line.includes("table"));
        const complete=await a.recall("tables",{action:"read",id:older});
        assert(complete.evidence.rows.includes("[0..219]"));
        const repeated=await a.recall("tables",{action:"read",id:older,query:"region"});
        assert(!repeated.evidence);
        const parent=await a.save("parent","tool",data);
        const secret=await a.save("parent","tool","parent-only");
        const branch={chatId:"child",metadata:{lcBranch:true},preparedHistory:[user("copied"),result(xml(data))]};
        await invoke(branch,estimate);
        await assert.rejects(a.recall("child",{action:"read",id:parent}));
        await invoke(branch);
        assert.equal((await a.recall("child",{action:"read",id:parent})).next,3500);
        assert.equal(await a.indexBranch("child",branch.preparedHistory),0);
        assert.equal(await a.indexBranch("child",[...branch.preparedHistory,result(xml(update))]),1);
        await assert.rejects(a.recall("child",{action:"read",id:parent,previous_id:secret}));
        const oldRead=Tools.Files.read;
        try {
            Tools.Files.read=async path=>path.endsWith(parent+".json")?{content:"{}"}:oldRead(path);
            await assert.rejects(a.recall("child",{action:"read",id:parent,offset:3500}));
        } finally {Tools.Files.read=oldRead;}
        assert.equal(await a.cachedSummary("tables",older,"stale",async()=>"stale",{current:()=>false}),null);
        assert.equal(await a.cachedSummary("tables",older,"stale",null),null);
        console.log("Nested tables, revisions, branch isolation and source revalidation passed");
    }
    {
        const a=require("./archive.js");
        const rows=Array(700).fill('{"x":12.300,"y":2}');
        const unusual=String.raw`{"x":9007199254740993,"x":2.000,"tag":"\u4e2d"}`;
        rows[317]=unusual;
        const raw="["+rows.join(",\n")+"]";
        const event={chatId:"table",rawInput:"/lc-fold",preparedHistory:[user("start"),result(xml(raw)),result(xml("1")),result(xml("2")),user("now")]};
        const out=(await invoke(event)).preparedHistory[1].content;
        assert(out.includes(unusual) && out.includes("[317] (line 318,"),out.slice(0,240));
        const proxy=JSON.stringify({success:true,data:raw});
        const wrapped=await invoke({...event,chatId:"proxy_table",preparedHistory:event.preparedHistory.map((v,i)=>i===1?result(xml(proxy)):v)});
        const shown=wrapped.preparedHistory[1].content;
        assert(shown.includes(unusual) && shown.includes("Different keys [317]"));
        const archiveId=shown.match(/LC#(\w+)/)[1];
        const archived=await a.recall("proxy_table",{action:"read",id:archiveId,query:"9007199254740993"});
        assert.equal(archived.match.at,proxy.indexOf("9007199254740993"));
        const id=out.match(/LC#(\w+)/)[1];
        const page=await a.recall("table",{action:"read",id,query:"9007199254740993"});
        assert.equal(page.match.at,raw.indexOf("9007199254740993"));
        assert.equal(page.next,3500);
        const original="İ"+"中".repeat(3498)+"🐈"+"[A.*]".repeat(900);
        const key=await a.save("utf","tool",original);
        const read=offset=>a.recall("utf",{action:"read",id:key,query:"[a.*]",offset});
        let p=await read(0), full=p.text;
        assert.equal(p.match.at,3501);
        while(p.next!==null) { p=await read(p.next); assert(!p.match); full+=p.text; }
        assert.equal(full,original);
        const large='{"a":1234567890123456789,"b":"'+"z".repeat(10000)+'"}';
        const obj=await invoke({...event,chatId:"obj",preparedHistory:[user("start"),result(xml(large)),result(xml("1")),result(xml("2")),user("now")]});
        assert(obj.preparedHistory[1].content.includes('1234567890123456789,"b": … [partial]'));
        let count=0;
        const gen=async()=>{ count++; return "too long"; };
        const retry=(route,bypass=false)=>a.cachedSummary("table",id,"q",gen,{route,bypass,maxLength:5});
        const clock=Date.now;
        try {
            let now=clock(); Date.now=()=>now;
            assert.equal(await retry("a"),null);
            now+=29999; await retry("a"); assert.equal(count,1);
            now++; await retry("a"); assert.equal(count,2);
            await retry("b"); await retry("b",true); assert.equal(count,4);
        } finally { Date.now=clock; }
    }
    const summaryPayload = {stage:"after_generate_summary",functionType:"SUMMARY",summaryChatId:"src",
        summaryResult:"概括",chatHistory:[user("甲对应蓝色"),answer("已记录")]};
    const native = patch => nativeSummary({eventPayload:{...summaryPayload,...patch}});
    for (const patch of [{stage:"before_generate_summary"},{summaryChatId:""},{summaryChatId:"../src"},
        {metadata:{isSubTask:true}},{chatHistory:[answer("<image data>")]},{chatHistory:[answer("redacted_thinking")]}])
        assert.equal(await native(patch),null);
    const savedSummary = await native({});
    const sourceId=savedSummary.summaryResult.match(/official:[a-f0-9]{16}/)[0];
    assert(savedSummary.summaryResult.includes("勿编造"));
    assert.equal(await native(savedSummary),null);
    await tool({action:"read",id:sourceId});
    assert.equal(reply.success,false);
    chat="src";
    await tool({action:"read",id:sourceId});
    assert.equal(reply.historicalData.kind,"official");
    assert(reply.historicalData.text.includes("甲对应蓝色"));
    const other=await require("./archive.js").save(chat,"tool","other");
    await tool({action:"read",id:"official:"+other});
    assert.equal(reply.success,false);
    await tool({action:"index"});
    assert(reply.historicalData.hits.some(h=>h.id===sourceId));
    assert(!JSON.stringify(reply).includes("甲对应蓝色"));
    const originalWrite=Tools.Files.write;
    Tools.Files.write=async()=>({success:false});
    assert.equal(await native({chatHistory:[user("写入失败")]}),null);
    Tools.Files.write=originalWrite;
    chat="chat_A";
    const {hasPruneMarker,PRUNE_MARKER}=require("./vendor/prune-marker.js");
    assert(hasPruneMarker("a\n"+PRUNE_MARKER+"\r\nb"));
    assert(!hasPruneMarker("source "+PRUNE_MARKER));

    const policy = require("./policy.js");
    for(const id of ["latest","paper-v1","experimental","latest","unknown"]) {
        const expected = id==="unknown" ? "latest" : id;
        const metadata = {lcPreset:id};
        const preview = policy.session("switch","",true,metadata);
        assert.equal(policy.analyze(h,preview,true).controller.settings.preset,expected);
        const st = policy.session("switch","",false,metadata);
        const ctrl = policy.analyze(h,st,false).controller;
        assert.equal(ctrl.est.paper,expected==="paper-v1");
        assert.equal(ctrl.est.experimental,expected==="experimental");
        assert.equal(policy.analyze(h,st,true).controller.settings.preset,expected);
        const result=await invoke({chatId:"presets",rawInput:"/lc-status",metadata});
        assert(result.processedInput.includes('"preset":"'+expected+'"'));
    }
    // Exercise the same estimate hook as the manual menu, without a model.
    {
        const window=205000;
        const history=[{kind:"SYSTEM",content:"rules"},user("constraints"),
            {kind:"TOOL_CALL",content:"read"},result(xml("文".repeat(410000))),
            answer("A".repeat(1100000)),user("continue")];
        const event={preparedHistory:history,chatId:"recover",metadata:{lcManual:true,lcWindow:window}};
        const tokenCount=rows=>rows.reduce((n,t)=>n+policy.tokens(t.content)+5,0);
        const original=JSON.stringify(history);
        const preview=await invoke(event,estimate);
        const sent=await invoke(event);
        assert.deepEqual(preview,sent);
        assert.equal(JSON.stringify(history),original);
        const recovered=sent.preparedHistory;
        assert(tokenCount(history)>4*window && tokenCount(recovered)<window/2);
        console.log("Manual recovery",tokenCount(history),"→",tokenCount(recovered),"window",window);
        assert.equal(calls,0);
        for(const i of [0,1,2,5]) assert.deepEqual(recovered[i],history[i]);
        assert.deepEqual(recovered[3].metadata,history[3].metadata);
        for(const i of [3,4]) {
            const id=recovered[i].content.match(/LC#(\w+)/)[1];
            const body=i===3 ? "文".repeat(410000) : history[i].content;
            assert(await require("./archive.js").matches("recover",id,i===3?"tool":"assistant",body));
        }
        const absent=await invoke({...event,preparedHistory:[{...user("task"),toolName:null},{...answer("x".repeat(60000)),toolName:null}]},estimate);
        assert(absent.preparedHistory.every(t=>t.toolName!==null),"null tool names must not become the literal string null");
        const grouped=[user("task"),result(long.repeat(25)+fail)];
        const mixed=(await invoke({...event,preparedHistory:grouped,metadata:{lcManual:true,lcWindow:16384}})).preparedHistory;
        assert(mixed[1].content.endsWith(fail));
        assert.equal(mixed[1].content.match(/\[LC#/g).length,25);
        assert(tokenCount(mixed)<16384*0.85);
        const locked=[user("文".repeat(200000)),answer("<image>"+"x".repeat(8000)),result(fail)];
        assert(!(await invoke({...event,preparedHistory:locked})).preparedHistory);
        assert.equal(await invoke({...event,rawInput:"/lc-full"}),null);
        assert.equal(await invoke({...event,metadata:{lcManual:true,lcWindow:window,isSubTask:true}}),null);
        const storage=Tools.Files.write;
        try {
            Tools.Files.write=async()=>({success:false});
            assert(!(await invoke({...event,chatId:"disk_error"})).preparedHistory);
        } finally { Tools.Files.write=storage; }
        const plain=[user("task"),answer("a".repeat(80000))];
        assert((await invoke({...event,preparedHistory:plain})).preparedHistory);
        assert.equal(await invoke({...event,preparedHistory:plain,metadata:{lcWindow:window}}),null);
    }
    const before=JSON.stringify(h), data=await invoke(), out=data.preparedHistory;
    assert.deepEqual(data,await invoke({},estimate));
    assert.equal(before,JSON.stringify(h));
    assert.equal(out.length,h.length);
    for(const i of [0,1,2,5,6,7,8,9]) assert.deepEqual(h[i],out[i]);
    assert(out[3].content.endsWith(fail));
    assert(!out[3].content.split("\n"+fail)[0].includes("MIDDLE"));
    assert.deepEqual(out[3].metadata,h[3].metadata);
    assert(out[4].content.length<1800);
    const id=out[3].content.match(/LC#(\w+)/)[1];
    await tool({action:"find",query:"middle"});
    assert.equal(reply.historicalData.hits[0].id,id);
    let offset=0,restored="";
    do {
        await tool({action:"read",id,offset});
        restored+=reply.historicalData.text;
        offset=reply.historicalData.next;
    } while(offset!==null);
    assert.equal(restored,body);
    const page=await invoke({rawInput:"/lc-read "+id+" 10000",preparedHistory:[]});
    assert(page.processedInput.includes("MIDDLE"));
    chat="chat_B";
    await tool({action:"read",id,chatId:"chat_A"}); assert(!reply.success);
    chat="chat_A";
    await tool({action:"read",id:"../bad"}); assert(!reply.success);
    for(const opts of [{rawInput:"/lc-full 原文"},{chatId:""},{chatId:"../"},{functionType:"SUMMARY"},{metadata:{isSubTask:true}},{preparedHistory:out},{preparedHistory:h.slice(0,7)},{stage:"before_finalize_prompt"},{preparedHistory:[...h,answer('<meta provider="openai:responses_reasoning">xxx</meta>')]}]) assert.equal(await invoke(opts),null);
    const phase=[user("task"),answer("决定 A\n"+"旧".repeat(33000)+"\n待办 B"),user("2"),answer("recent"),user("3"),user("now")];
    const base={preparedHistory:phase};
    const local=(await invoke(base)).preparedHistory;
    assert(local[1].content.includes("待办 B")); assert(local[1].content.length<2200);
    assert.deepEqual(local.slice(2),phase.slice(2));
    await tool({action:"read",id:local[1].content.match(/LC#(\w+)/)[1]});
    assert.equal(reply.historicalData.kind,"phase");
    const ai={...base,rawInput:"/lc-ai summarize"};
    await invoke(ai,estimate); assert.equal(calls,0);
    assert((await invoke(ai)).preparedHistory[1].content.includes("模型阶段摘要"));
    assert.equal(calls,1);
    const chain=[user("task"),...Array.from({length:10},()=>({kind:"TOOL_RESULT",content:xml("x".repeat(10000)).replaceAll("tool_result_a2_B","tool_result")}))];
    const chainOut=(await invoke({chatId:"single",preparedHistory:chain,metadata:{lcContinuation:true}})).preparedHistory;
    assert.deepEqual(chainOut.slice(-2),chain.slice(-2));
    assert.equal(chainOut.filter(t=>t.content.includes("[LC#")).length,8);
    const many=Array.from({length:40},(_,i)=>[user(String(i)),answer("x".repeat(2000))]).flat();
    const longChat={chatId:"many",preparedHistory:many};
    const shrunk=(await invoke(longChat)).preparedHistory;
    assert.deepEqual(shrunk.filter(t=>t.kind==="USER"),many.filter(t=>t.kind==="USER"));
    assert.deepEqual(shrunk.slice(-6),many.slice(-6));
    const size=history=>history.reduce((s,t)=>s+t.content.length,0);
    assert(size(shrunk)<size(many)*0.8);
    console.log("Regression • chain",size(chain),size(chainOut),"• chat",size(many),size(shrunk));
    assert.match((await invoke({...longChat,rawInput:"/lc-freeze"})).processedInput, /"frozen":true/);
    assert.equal(await invoke(longChat),null);
    assert((await invoke({...longChat,rawInput:"/lc-resume"})).preparedHistory);
    assert((await invoke({...longChat,rawInput:"/lc-status"})).processedInput.includes("phases"));
    const noPressure=await invoke({...longChat,chatId:"large",rawInput:"/lc-window 131072"});
    assert.equal(noPressure,null);
    assert.equal(await invoke({...longChat,chatId:"large"}),null);
    const near = {...longChat,chatId:"near",metadata:{lcWindow:131072,lcHot:true,lcGuard:true}};
    const warm = await invoke({...near,metadata:{...near.metadata,lcWarm:true,lcContinuation:true}});
    assert(size(warm.preparedHistory) < size(many));
    assert.deepEqual(warm.preparedHistory.slice(-6),many.slice(-6));
    assert.deepEqual(await invoke(near),warm);
    assert.equal(await invoke({...near,metadata:{...near.metadata,lcGuard:false}}),null);
    assert.equal(await invoke({...near,rawInput:"/lc-full"}),null);
    assert.equal(calls,1);
    // A wider model must not automatically restore previously folded text.
    const windows = Array.from({length:34},(_,i)=>[user("u"+i),answer("x".repeat(60000)+i)]).flat();
    const switchBase = {chatId:"switch",preparedHistory:windows,metadata:{lcWindow:205000,lcGuard:true}};
    const small = await invoke(switchBase);
    const big = {...switchBase,metadata:{lcWindow:1048576,lcGuard:true}};
    const units = turns=>turns.reduce((n,t)=>n+require("./policy.js").tokens(t.content),0);
    assert.equal(units(windows),510000);
    assert(units(small.preparedHistory)<115000);
    assert.deepEqual(await invoke(big,estimate),small);
    assert.deepEqual(await invoke(big),small);
    assert.equal(await invoke({...big,rawInput:"/lc-full"}),null);
    assert.equal(await invoke({...big,chatId:"other"}),null);
    assert.equal(await invoke({...big,metadata:{...big.metadata,lcGuard:false}}),null);
    const edited = windows.slice();
    edited[1] = answer("changed".repeat(5000));
    const view = (await invoke({...big,preparedHistory:edited})).preparedHistory;
    // The economic policy may independently fold an edit. It must use the new source.
    if (view[1].content.includes("[LC#")) {
        const editedId=view[1].content.match(/LC#(\w+)/)[1];
        assert.notEqual(editedId,small.preparedHistory[1].content.match(/LC#(\w+)/)[1]);
        assert(await require("./archive.js").matches("switch",editedId,"phase",JSON.stringify([edited[1]])));
        assert(view[1].content.includes("changed"));
    } else assert.deepEqual(view[1],edited[1]);
    assert.deepEqual(view.slice(-6),windows.slice(-6));
    assert.equal(units([answer("中".repeat(120000))]),180000);
    const previousRead = Tools.Files.read;
    Tools.Files.read=async file=>file.endsWith("folded-v1.json")?previousRead(file):{content:"{}"};
    assert.equal(await invoke(big),null);
    Tools.Files.read=previousRead;
    console.log("Model switch",units(small.preparedHistory),units((await invoke(big)).preparedHistory));
    const auto={...base,chatId:"auto",rawInput:"/lc-auto"};
    assert((await invoke(auto)).preparedHistory[1].content.includes("模型阶段摘要"));
    assert.equal(calls,2);
    await invoke(auto); assert.equal(calls,2);
    const bad=[user("task"),result(xml("x".repeat(10000)+"\n[exit code: 1]")),...chain.slice(-2)];
    assert.equal(await invoke({preparedHistory:bad}),null);
    const recent = {chatId:"pressure",preparedHistory:[user("now"),result(long)],
        metadata:{lcWindow:4096,lcPressure:true,lcContinuation:true}};
    assert.equal(await invoke({...recent,metadata:{lcWindow:4096,lcPressure:false}}),null);
    assert.equal(await invoke({...recent,metadata:{lcWindow:205000,lcPressure:true}}),null);
    const recentShrunk = await invoke(recent);
    assert(recentShrunk.preparedHistory[1].content.includes("[LC#"));
    assert.deepEqual(await invoke(recent,estimate),recentShrunk);
    for (const unsafe of [fail,xml("<image>"+body),xml(body+"<meta>")]) {
        assert.equal(await invoke({...recent,preparedHistory:[user("now"),result(unsafe)]}),null);
    }
    // Independent runtimes exchange opaque receipts. Rebuilding, paging and
    // previewing the same history must not create additional learning steps.
    {
        const store=require("./archive.js");
        const id="feedback";
        const event={chatId:id,metadata:{lcPreset:"experimental",lcWindow:4096,lcPressure:true},
            preparedHistory:[user("first"),result(long)]};
        const first=await invoke(event);
        const key=first.preparedHistory[1].content.match(/LC#(\w+)/)[1];
        const a=await store.getPolicy(id);
        assert.equal(a.pending.length,1);
        assert.equal(a.preset,"experimental");
        await store.recall(id,{action:"index"});
        await store.recall(id,{action:"find",query:"absent"});
        await invoke({...event,rawInput:"/lc-read "+key},estimate);
        assert.deepEqual(await store.receipts(id),[]);
        for(const offset of [0,3500]) await store.recall(id,{action:"read",id:key,offset});
        await invoke(event,estimate);
        assert.deepEqual(await store.getPolicy(id),a);
        await invoke(event);
        const b=await store.getPolicy(id);
        assert.equal(b.reads,1);
        assert.equal(b.pending.length,0);
        assert(b.est.offloadAlpha>a.est.offloadAlpha);
        assert(b.est.tau>a.est.tau);
        assert(!JSON.stringify(b).includes("MIDDLE"));
        await invoke(event);
        assert.equal((await store.getPolicy(id)).reads,1);
        assert.deepEqual(await store.receipts("unrelated"),[]);
        const settings={chatId:"options",preparedHistory:[user("prompt")]};
        const receipt=await invoke({...settings,rawInput:"/lc-preset paper-v1"});
        assert.match(receipt.processedInput, /"saved":true,"preset":"paper-v1"/);
        assert.match(receipt.processedInput, /Do not call tools/);
        await invoke({...settings,rawInput:"/lc-rates 10 2 15"});
        await invoke({...settings,rawInput:"/lc-freeze"});
        assert.equal((await store.getPolicy("options")).freeze,true);
        const fresh=()=>{delete require.cache[require.resolve("./policy.js")];return require("./policy.js")};
        const cold=fresh(), state=await cold.prepare("options","",false,{});
        assert.equal(state.preset,"paper-v1");
        assert.equal(state.freeze,true);
        assert.deepEqual(state.rates,[10,2,15]);
        await invoke({...settings,rawInput:"/lc-disable"});
        assert((await store.getPolicy("options")).disabled);
        await invoke({...settings,rawInput:"/lc-enable"});
        const enabled=await store.getPolicy("options");
        assert(!enabled.disabled && enabled.freeze && enabled.override==="paper-v1");
        await invoke({...settings,rawInput:"/lc-resume"});
        for(let i=0;i<21;i++) await store.save("options","phase","needle "+i);
        await assert.rejects(store.recall("options",{action:"find",query:"needle"}),/LC_REFINE/);
        await invoke({...settings,rawInput:"/lc-preset default"});
        await invoke({...settings,rawInput:"/lc-rates default"});
        const page=await store.recall("options",{action:"find",query:"needle"});
        assert(page.truncated && page.hits.length===20 && page.next===20);
        assert.equal((await store.recall("options",{action:"find",query:"needle",offset:page.next})).hits.length,1);
        const option=await fresh().prepare("options","",false,{});
        assert.equal(option.preset,"latest");
        assert(!option.freeze && !option.rates);
        const cfg=policy.analyze(h,policy.session("card","",true,{lcModel:"gpt-5.4"}),true).controller.cfg;
        assert.deepEqual(cfg.rates,[2.5,0.25,15]);
        assert.equal(cfg.cliff,272000);
        const proxy=policy.analyze(h,policy.session("proxy","",true,{lcModel:"proxy/gpt-5.4"}),true);
        assert.deepEqual(proxy.controller.cfg.rates,[1,1,1]);
        const sample={total:20000,target:60000,decision:{},controller:{cfg:{rates:[10,1,15],usableWindow:100000}}};
        const suffix=[answer("x".repeat(79980))];
        assert(policy.deferRewrite(sample,suffix,0,19900,false,{}));
        assert(!policy.deferRewrite(sample,suffix,0,19900,true,{}));
        assert(!policy.deferRewrite(sample,suffix,0,19900,false,{lcContinuation:true}));
        assert(!policy.deferRewrite(sample,suffix,0,10000,false,{}));
        const coldRead=await fresh().prepare(id,"",false,event.metadata);
        const restored=policy.analyze(event.preparedHistory,coldRead,false);
        assert.equal(restored.feedback.reads,1);
        assert.equal(restored.controller.est.tau,b.est.tau);
        console.log("Feedback, restart, controls, rates and search passed");
    }
    Tools.Chat.call=async()=>{throw Error("offline")};
    assert((await invoke(base)).preparedHistory[1].content.includes("模型阶段摘要"));
    assert.deepEqual((await invoke({...ai,chatId:"offline"})).preparedHistory,local);
    Tools.Files.write=async()=>({success:false});
    assert.equal(await invoke({...base,chatId:"writeFailure"}),null);
    assert((await invoke({...recent,chatId:"failArchive"})).lcStatus.includes("保留原文"));
    Tools.Files.read=async()=>({content:"{}"});
    assert.equal(await invoke(),null);
    const count=a=>a.reduce((s,t)=>s+t.content.length,0);
    console.log("OK • tool",count(h),count(out),"• phase",count(phase),count(local));
    if(process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify(payload));
    if(process.argv[3]) assert.deepEqual(JSON.parse(fs.readFileSync(process.argv[3])).results[0].result,data);
}
run().finally(()=>fs.rmSync(temp,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1});
