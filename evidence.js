"use strict";
const {numericTable,incomplete}=require("./vendor/penro-tables.js");
const {observedText}=require("./vendor/penro-revisions.js");
const {findEvidence}=require("./vendor/penro-evidence.js");

// Only unwrap the exact two-key Operit stdout envelope. Archive the original.
function source(raw) {
    if (raw.length>200000) return raw;
    const prefix=raw.match(/^\s*\{\s*"success"\s*:\s*true\s*,\s*"data"\s*:\s*"/);
    if (prefix && raw.trimEnd().endsWith("}")) {
        try {
            const data=JSON.parse(raw.trimEnd().slice(prefix[0].length-1,-1));
            if (typeof data==="string") return data;
        } catch (_) {}
    }
    return raw;
}

function proof(row,query) {
    const raw=source(row.text);
    // The vault adapter accepts only an already verified record from this chat.
    if (raw.length>200000) return;
    let bytes=0;
    for (const ch of raw) {
        const cp=ch.codePointAt(0);
        bytes+=cp<128?1:cp<2048?2:cp<65536?3:4;
        if (bytes>262144) return;
    }
    const hit=findEvidence({proofs:[{target:row.id}],query,
        loadBoundIngress:()=>({text:raw,bytes})});
    if (hit && (!hit.rows || hit.rows.length<=4096)) return {...hit,source:raw===row.text?"archive":"stdout"};
}

function compare(previous,current) {
    if (previous.kind!=="tool" || current.kind!=="tool") throw Error("tool archives only");
    const a=source(previous.text), b=source(current.text);
    if (a.length>200000 || b.length>200000) return;
    return observedText(a,b);
}
function preview(raw,sample,limit) {
    const table=numericTable(raw);
    if (!table) return sample;
    if (table.complete) {
        if (sample && sample.includes("Different ") && sample.length+1+table.text.length<=limit)
            return sample+"\n"+table.text;
        if (table.text.length<=limit && !sample?.includes("Different ")) return table.text;
    }
    return sample && sample.length+1+incomplete.length<=limit ? sample+"\n"+incomplete : sample;
}
Object.assign(exports,{proof,compare,preview,source});

// Translate adjacent Operit call/result records to the subset of the DSH
// session API consumed by retainedTables. Ambiguous batches do not qualify.
exports.protectedTables=function(history,tokens,window) {
    const nodes=[], prices=[], events=[];
    for(let i=0;i<history.length;i++) {
        const turn=history[i];
        nodes.push(i);
        if(turn.kind==="TOOL_CALL") {
            let j=i+1;
            const calls=[];
            while(j<history.length && history[j].kind==="TOOL_RESULT") {
                const id=history[j].metadata?.toolCallId;
                if(id) calls.push({type:"tool-call",id});
                j++;
            }
            const id=turn.metadata?.toolCallId;
            if(j===i+2 && !id && !calls.length) calls.push({type:"tool-call",id:String(j-1)});
            else if (!id || calls.length!==1 || calls[0].id!==id) continue;
            events[i]={type:"assistant/message",data:{message:{content:calls}}};
        } else if(turn.kind==="TOOL_RESULT") {
            const content=[];
            for(const m of turn.content.matchAll(/<(tool_result(?:_[a-zA-Z0-9_]+)?)\b[^>]*\bstatus="success"[^>]*>\s*<content>([\s\S]*?)<\/content>\s*<\/\1>/g)) {
                if(m[2].length<=200000) content.push({type:"text",text:source(m[2])});
            }
            events[i]={type:"tool/result",data:{message:{toolCallId:turn.metadata?.toolCallId || String(i),content}}};
        } else continue;
        prices.push({seq:i,tokens:tokens(turn.content)+5});
    }
    return require("./vendor/penro-tables.js").retainedTables(
        {surface:{nodes},eventAt:i=>events[i]}, {nodes:prices},window);
};
