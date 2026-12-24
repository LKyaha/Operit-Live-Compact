"use strict";
const penro = require("./vendor/penro-policy.js");
const plan = require("./vendor/plan.js");
const sessions = new Map();
const {label} = require("./archive.js");

// Operit does not expose the provider tokenizer or its billing cache to a stock finalize hook.
function tokens(s) {
    let units = 0;
    for (let i=0;i<s.length;i++) units += s.charCodeAt(i)>127 ? 3 : 1;
    return Math.ceil(units/4);
}
function session(chat,input,estimate,meta) {
    const old = sessions.get(chat) || {window:16384,freeze:false,auto:false};
    const state = {...old};
    const command = /^\/lc-(freeze|resume|auto|local|window)(?:\s+(\d+))?(?:\s|$)/i.exec(input);
    if (command) {
        const op=command[1].toLowerCase();
        if(op==="freeze" || op==="resume") state.freeze=op==="freeze";
        if(op==="auto" || op==="local") state.auto=op==="auto";
        if(op==="window" && +command[2]>=4096 && +command[2]<=4000000) state.window=+command[2];
    }
    if (Number.isSafeInteger(meta?.lcWindow) && meta.lcWindow>=4096) state.window=meta.lcWindow;
    if (!estimate) {
        sessions.delete(chat);
        if (sessions.size>=64) sessions.delete(sessions.keys().next().value);
        sessions.set(chat,state);
    }
    return state;
}
function analyze(h,state,estimate) {
    const rates = penro.resolvePriceRates("",[1,1,1]);
    const cfg = {preset:"latest",rates,usableWindow:state.window,readHardCapTokens:4096};
    const controller = new penro.PolicyController(cfg);
    // Reuse observed growth, without feeding UI estimates back as real steps.
    if (state.previous && state.previous.cfg.usableWindow===state.window) {
        const source=state.previous;
        Object.assign(controller,source);
        controller.est=Object.assign(new penro.SessionEstimators("latest"),source.est);
        for(const [k,v] of Object.entries(source.est)) if(Array.isArray(v)) controller.est[k]=v.slice();
    }
    const users=[],tools=[];
    let total=0;
    const nodes=h.map((t,i)=>{
        const count=tokens(t.content)+5;
        total+=count;
        if(t.kind==="USER") users.push(i);
        if(t.kind==="TOOL_RESULT") tools.push(i);
        const kind=({USER:"user",SUMMARY:"summary",SYSTEM:"system"})[t.kind] || "work";
        return {id:String(i),tokens:count,kind,complete:t.kind!=="TOOL_CALL"};
    });
    if(state.userCount!==users.length) controller.onUserTurn();
    // Re-rendering the same history is not a new step and must not accrue extra rent.
    const key=state.window+":"+h.map(t=>t.kind+label(t.content)).join(",");
    const decision=state.lastKey===key ? state.lastDecision : controller.decide(nodes,total);
    if(!estimate) {state.lastKey=key;state.lastDecision=decision;}
    if(!estimate) {state.previous=controller;state.userCount=users.length;}
    const target=Math.max(1024,state.window-decision.brakingMargin);
    const authorized=new Set(decision.authorizedWorkIds);
    function offload(body,preview) {
        return penro.shouldOffloadMeasuredIngress(rates,1,total,controller.getCarrySteps(),
            tokens(body),tokens(preview),controller.getOffloadPrior(),4096,tokens(preview));
    }
    return {users,tools,total,target,decision,authorized,offload,controller};
}
exports.session=session;
exports.analyze=analyze;
exports.tokens=tokens;
exports.plan=plan;
