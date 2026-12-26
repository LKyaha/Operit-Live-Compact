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
    assert.equal(await invoke({...longChat,rawInput:"/lc-freeze"}),null);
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
