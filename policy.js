"use strict";
const penro = require("./vendor/penro-policy.js");
const plan = require("./vendor/plan.js");
const sessions = new Map();
const {label} = require("./archive.js");

// Operit does not expose the provider tokenizer or its billing cache to a stock finalize hook.
function tokens(s) {
    let units = 0;
    // Mirror Operit ChatUtils.estimateTokenCount (not the provider tokenizer).
    for (let i=0;i<s.length;i++) {
        const c = s.charCodeAt(i);
        units += c >= 0x4e00 && c <= 0x9fff ? 6 : 1;
    }
    return Math.floor(units/4);
}
function session(chat,input,estimate,meta) {
    const old = sessions.get(chat) || {window:16384,freeze:false,auto:false};
    const preset = ["paper-v1","experimental"].includes(meta?.lcPreset) ? meta.lcPreset : "latest";
    const model=String(meta?.lcModel || "").slice(0,256);
    const state = {...old,preset,model};
    if (old.preset !== preset || old.model !== model) {
        for (const key of ["previous","lastKey","lastDecision","userCount","stats"]) delete state[key];
    }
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
    const model=state.model || "";
    // An unknown proxy model has no usable price evidence.
    const reference=model && !model.includes("/") ? penro.resolvePriceRates(model) : null;
    const rates=state.rates || (reference && reference.join()!=="10,1,50" ? reference : [1,1,1]);
    const cfg = {preset:state.preset,rates,usableWindow:state.window,readHardCapTokens:4096,
        cliff:reference && !state.rates ? penro.resolvePricingCliff(model) : undefined,lambda:penro.resolveModelConservatism(model).lambda};
    const controller = new penro.PolicyController(cfg);
    // Reuse observed growth, without feeding UI estimates back as real steps.
    if (state.previous && state.previous.cfg.usableWindow===state.window) {
        const source=state.previous;
        Object.assign(controller,source);
        controller.updateConfig(cfg);
        controller.est=Object.assign(new penro.SessionEstimators(state.preset),source.est);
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

    // Re-rendering the same history is not a new step and must not accrue extra rent.
    const key=JSON.stringify([state.preset,state.model,rates])+":"+state.window+":"+h.map(t=>t.kind+label(t.content)).join(",");
    const turn=label(users.length+":"+(h[users[users.length-1]]?.content || ""));
    const feedback=observe(state,controller,turn,label(key),state.previous?.cfg.usableWindow!==state.window);
    const same=state.lastKey===key && feedback.reads===(state.snapshot?.reads || 0);
    const decision=same ? state.lastDecision : controller.decide(nodes,total);
    if(!estimate) {state.lastKey=key;state.lastDecision=decision;}
    if(!estimate) {state.previous=controller;state.userCount=users.length;}
    const target=Math.max(1024,state.window-decision.brakingMargin);
    const authorized=new Set(decision.authorizedWorkIds);
    function offload(body,preview) {
        return penro.shouldOffloadMeasuredIngress(rates,1,total,controller.getCarrySteps(),
            tokens(body),tokens(preview),controller.getOffloadPrior(),4096,tokens(preview));
    }
    return {users,tools,total,target,decision,authorized,offload,controller,feedback,events:[]};
}
exports.current=(chat,state)=>sessions.get(chat)===state;
exports.session=session;
exports.analyze=analyze;
exports.tokens=tokens;
exports.plan=plan;

// Persist only bounded numeric feedback and opaque labels. Do not serialize
// controller internals, prompts, decisions or model-generated content.
const archive = require("./archive.js");
const presets = ["latest","paper-v1","experimental"];
const numeric = ["tau","offloadAlpha","offloadBeta","offloadDiscounts","doneCompactions",
    "archiveMisses","carrySteps","intervalSteps","stageCalls","ewmaSummaryRatio","ewmaCompactOut"];
const validId = s=>typeof s==="string" && /^[a-f0-9]{16}$/.test(s);
const count = n=>Number.isSafeInteger(n) && n>=0 && n<1e9 ? n : 0;
exports.prepare = async (chat,input,estimate,meta)=>{
    const saved=await archive.getPolicy(chat);
    const command=/^\/lc-preset\s+(latest|paper-v1|experimental|default)(?:\s|$)/i.exec(input);
    let override=command ? command[1].toLowerCase() : saved.override;
    if (!presets.includes(override)) override=null;
    const state=session(chat,input,estimate,{...meta,lcPreset:override || meta?.lcPreset});
    if (!/^\/lc-(freeze|resume)(?:\s|$)/i.test(input) && typeof saved.freeze==="boolean") state.freeze=saved.freeze;
    const toggle=/^\/lc-(enable|disable)(?:\s|$)/i.exec(input);
    state.disabled=toggle ? toggle[1].toLowerCase()==="disable" : saved.disabled===true;
    state.override=override;
    const price=/^\/lc-rates\s+(default|[0-9.]+\s+[0-9.]+\s+[0-9.]+)\s*$/.exec(input);
    const offered=price ? price[1].split(/\s+/).map(Number) : saved.rates;
    state.rates=null;
    if (Array.isArray(offered) && offered.length===3 && offered.every(n=>Number.isFinite(n)&&n>=0&&n<=1e6)
        && offered[0]>=offered[1] && offered[1]>0) state.rates=offered;
    state.snapshot=saved.preset===state.preset ? saved : {};
    state.receipts=await archive.receipts(chat);
    if (saved.preset && saved.preset!==state.preset) state.snapshot.cursor=state.receipts[state.receipts.length-1];
    if (!estimate && (command || price || toggle || /^\/lc-(freeze|resume)(?:\s|$)/i.test(input))) {
        state.saved=await archive.putPolicy(chat,{...state.snapshot,override,rates:state.rates,disabled:state.disabled,freeze:state.freeze,preset:state.preset});
    }
    return state;
};
function observe(state,controller,turn,key,restore) {
    const s=state.snapshot || {};
    if (restore && s.est) {
        for (const k of numeric) {
            const v=s.est[k];
            if (Number.isFinite(v) && v>=0 && v<1e9 && (v>0 || !["tau","carrySteps","offloadAlpha","offloadBeta"].includes(k))) controller.est[k]=v;
        }
        controller.est.missedThisTurn=s.est.missedThisTurn===true;
        controller.justCompacted=s.cooldown===true;
    }
    const pending=new Map(Array.isArray(s.pending) ? s.pending.slice(-256).filter(a=>Array.isArray(a)&&validId(a[0])&&count(a[1])===a[1]) : []);
    const seen=new Set(Array.isArray(s.seen) ? s.seen.filter(validId).slice(-256) : []);
    const recalled=new Set(Array.isArray(s.recalled) ? s.recalled.filter(validId).slice(-256) : []);
    const step=count(s.step)+(s.key===key ? 0 : 1);
    const receipts=state.receipts || [];
    const cursor=receipts.lastIndexOf(s.cursor);
    let reads=count(s.reads);
    // Receipts arrived during the preceding turn. Apply before the boundary
    // so that a quiet turn decays the right counters.
    for (const receipt of receipts.slice(cursor+1)) {
        const id=receipt.slice(17);
        if (recalled.has(id) || recalled.size>=256) continue;
        recalled.add(id);
        if (pending.has(id)) {
            if (state.preset==="experimental") controller.registerReread(pending.get(id));
            else controller.onOffloadOutcome(true);
            pending.delete(id);
        }
        if (controller.onReuseObserved(controller.getReuseTau(),true)!==false) reads++;
    }
    if (turn!==s.turn) {
        controller.onUserTurn();
        recalled.clear();
    }
    if (state.preset!=="experimental") for (const [id,start] of pending) {
        if (step-start>=Math.round(controller.getReuseTau())) {
            controller.onOffloadOutcome(false);
            pending.delete(id);
        }
    }
    return {seen,pending,recalled,turn,step,key,reads,cursor:receipts[receipts.length-1]};
}
exports.commit = async (chat,state,policy,events)=>{
    const c=policy.controller, f=policy.feedback;
    let removedTokens=0,summaryTokens=0;
    for (const event of events) {
        if (f.seen.has(event.id)) continue;
        f.seen.add(event.id);
        if (event.kind==="tool") {
            f.pending.set(event.id,state.preset==="experimental" ? c.registerOffload() : f.step);
        } else {
            removedTokens+=event.before;
            summaryTokens+=event.after;
        }
    }
    if (removedTokens>summaryTokens) c.onCompacted({kind:"append",pool:"done",removedTokens,summaryTokens});
    const est={missedThisTurn:c.est.missedThisTurn};
    for (const k of numeric) if (Number.isFinite(c.est[k])) est[k]=c.est[k];
    const snapshot={...f,preset:state.preset,override:state.override,rates:state.rates,disabled:state.disabled,freeze:state.freeze,est,
        cooldown:c.justCompacted,seen:[...f.seen].slice(-256),pending:[...f.pending].slice(-256),recalled:[...f.recalled]};
    if (JSON.stringify(snapshot)!==JSON.stringify({...state.snapshot,chat:undefined})) await archive.putPolicy(chat,snapshot);
};


// Bound the prefix invalidation cost even when an exact cache quote is unavailable.
// The suffix after the first edit is an upper bound, not provider-reported usage.
exports.deferRewrite = function(policy,history,first,total,explicit,metadata) {
    if (explicit || first<0 || policy.decision.urgent || policy.total>=policy.target ||
        policy.total>=policy.controller.cfg.usableWindow*0.70 ||
        metadata?.lcContinuation || metadata?.lcHot) return false;
    const [uncached,cached]=policy.controller.cfg.rates;
    if (uncached<=cached) return false;
    const saved=policy.total-total;
    const suffix=history.slice(first).reduce((n,t)=>n+tokens(t.content)+5,0);
    return saved<=0 || suffix-saved>8*saved;
};
