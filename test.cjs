"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const temp = fs.mkdtempSync(path.join(require("node:os").tmpdir(),"lc-test-"));
let send,estimate,reply,chat="chat_A",calls=0;
global.ToolPkg = {
    getConfigDir:()=>temp,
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
require("./main.js").registerToolPkg();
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
    Tools.Chat.call=async()=>{throw Error("offline")};
    assert((await invoke(base)).preparedHistory[1].content.includes("模型阶段摘要"));
    assert.deepEqual((await invoke({...ai,chatId:"offline"})).preparedHistory,local);
    Tools.Files.write=async()=>({success:false});
    assert.equal(await invoke({...base,chatId:"writeFailure"}),null);
    Tools.Files.read=async()=>({content:"{}"});
    assert.equal(await invoke(),null);
    const count=a=>a.reduce((s,t)=>s+t.content.length,0);
    console.log("OK • tool",count(h),count(out),"• phase",count(phase),count(local));
    if(process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify(payload));
    if(process.argv[3]) assert.deepEqual(JSON.parse(fs.readFileSync(process.argv[3])).results[0].result,data);
}
run().finally(()=>fs.rmSync(temp,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1});
