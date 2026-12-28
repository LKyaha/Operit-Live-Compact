"use strict";

// The chat identifier comes from Operit only. Never accept a path from the model.
function folder(chat) {
    if (typeof chat !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(chat)) throw Error("chat unavailable");
    const root = ToolPkg.getConfigDir("local.operit.livecompact");
    if (!root || root[0] !== "/") throw Error("storage unavailable");
    const key = chat.split("").map(c => c.charCodeAt(0).toString(16)).join("");
    return root + "/archives/v1/" + key;
}

// Non-security content label. Exact comparison is required before replacing any text.
function label(value) {
    let a = 2166136261, b = 5381;
    for (let i = 0; i < value.length; i++) {
        const c = value.charCodeAt(i);
        a = Math.imul(a ^ c, 16777619);
        b = Math.imul(b, 33) ^ c;
    }
    return [a,b].map(x => (x >>> 0).toString(16).padStart(8,"0")).join("");
}

function file(chat, id) {
    if (typeof id !== "string" || !/^[0-9a-f]{16}$/.test(id)) throw Error("invalid id");
    return folder(chat) + "/" + id + ".json";
}
async function load(chat, id) {
    const row = JSON.parse((await Tools.Files.read(file(chat,id))).content);
    if (row.chat !== chat || row.id !== id || typeof row.text !== "string" ||
        label(row.kind + "\n" + row.text) !== id) throw Error("bad archive");
    return row;
}

// This bounded index has no message text. A hit still requires exact archive verification.
async function foldedKeys(chat) {
    try {
        const path = folder(chat)+"/folded-v1.json";
        if (!(await Tools.Files.exists(path)).exists) return new Set();
        const keys = JSON.parse((await Tools.Files.read(path)).content);
        return new Set(keys.filter(k=>/^[a-f0-9]{16}:[a-f0-9]{16}:[0-9]+$/.test(k)).slice(-512));
    } catch (_) { return new Set(); }
}
async function rememberFolds(chat,keys) {
    try {
        await Tools.Files.write(folder(chat)+"/folded-v1.json",JSON.stringify([...keys].slice(-512)),false);
    } catch (_) { /* An index miss must not undo verified compression. */ }
}
async function matches(chat, id, kind, text) {
    try {
        const row = await load(chat,id);
        return row.kind === kind && row.text === text;
    } catch (_) { return false; }
}
exports.foldedKeys = foldedKeys;
exports.rememberFolds = rememberFolds;
exports.matches = matches;

async function save(chat, kind, text) {
    const id = label(kind + "\n" + text);
    const path = file(chat,id);

    const stat = await Tools.Files.exists(path);
    if (stat.exists === false) {
        await Tools.Files.mkdir(folder(chat), true);
        const data = JSON.stringify({chat,id,kind,text});
        const result = await Tools.Files.write(path,data,false);
        if (result && result.success === false) throw Error("write failed");
    }
    const stored = await load(chat,id);
    if (stored.text !== text || stored.kind !== kind) throw Error("verification failed");
    return id;
}

function position(n) {
    const i = Number(n || 0);
    if (!Number.isSafeInteger(i) || i < 0) throw Error("bad offset");
    return i;
}
function boundary(s,n) {
    return n > 0 && n < s.length && /[\uDC00-\uDFFF]/.test(s[n]) ? n-1 : n;
}
// Match on the source so Unicode case expansion cannot shift the offsets.
function evidence(text,query,start,end) {
    if (!query.trim()) return;
    const literal=query.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
    const re=new RegExp(literal,"iu");
    const m=re.exec(text.slice(start,end));
    if(!m) return;
    const at=start+m.index, offset=boundary(text,Math.max(0,at-80));
    return {at,offset,preview:text.slice(offset,boundary(text,Math.min(text.length,at+m[0].length+96)))};
}
async function recall(chat, params) {
    const offset = position(params.offset);
    const q = String(params.query || "").slice(0,128);
    if (params.action === "read") {
        const official = typeof params.id === "string" && params.id.startsWith("official:");
        const row = await load(chat, official ? params.id.slice(9) : params.id);
        if (official && row.kind !== "official") throw Error("wrong archive kind");
        const start = boundary(row.text, Math.min(offset,row.text.length));
        const end = boundary(row.text, Math.min(start+3500,row.text.length));
        const match=q.trim() && !offset ? evidence(row.text,q,0,row.text.length) : null;
        return {id:row.id,kind:row.kind,start,...(match ? {match} : {}),next:end < row.text.length ? end : null,
            total:row.text.length,text:row.text.slice(start,end)};
    }
    if (params.action !== "find" && params.action !== "index") throw Error("bad action");

    const files = (await Tools.Files.list(folder(chat))).entries.map(e => e.name)
        .filter(n => /^[0-9a-f]{16}\.json$/.test(n)).sort();
    const search=params.action==="find" && !!q.trim();
    const paper=search && (await exports.getPolicy(chat)).preset==="paper-v1";
    const limit=search ? (paper ? 21 : 20) : 8;
    const hits = [];
    let skipped = 0, i = offset;
    for (; i < Math.min(files.length,offset+(search ? 64 : 20)) && hits.length < limit; i++) {
        try {
            const row = await load(chat, files[i].slice(0,16));
            if (params.action === "index") {
                hits.push({id:(row.kind === "official" ? "official:" : "")+row.id,kind:row.kind,total:row.text.length});
                continue;
            }
            const hit=search ? evidence(row.text,q,0,row.text.length) : {offset:0,preview:row.text.slice(0,boundary(row.text,160))};
            if (hit) hits.push({id:row.id,kind:row.kind,...hit});
        } catch (_) { skipped++; }
    }
    if (paper && hits.length>20) throw Error("LC_REFINE");
    if (search && !paper && hits.length===20) return {hits,skipped,truncated:true,
        hint:"已达 20 条，请缩小查询范围或用 next 翻页。Narrow the query or follow next.",next:i<files.length ? i : null};
    return {hits,skipped,next:i < files.length ? i : null};
}
// Keep model-generated summaries separate from the immutable source records.
async function cachedSummary(chat,id,question,generate,options={}) {
    const name = file(chat,id) + "." + label(question) + ".summary";
    try {
        if ((await Tools.Files.exists(name)).exists) {
            const row = JSON.parse((await Tools.Files.read(name)).content);
            if (row.chat === chat && row.id === id && row.question === question && row.summary?.length < (options.maxLength ?? Infinity) &&
                typeof row.summary === "string" && row.summary.length <= 1900 &&
                !/<\/?(?:tool|meta|status)/i.test(row.summary)) return row.summary;
            if (row.chat !== chat || row.id !== id || row.question !== question) return null;
        }
        if (!generate) return null;
        const retry = name+".retry";
        const key = label(JSON.stringify([options.route,options.maxLength]));
        if (!options.bypass && (await Tools.Files.exists(retry)).exists) {
            const prev = JSON.parse((await Tools.Files.read(retry)).content);
            const age=Date.now()-prev.time;
            if (prev.key===key && age>=0 && age<30000) return null;
        }
        let summary;
        try { summary = await generate(); } catch (_) { summary = null; }
        if (!summary || summary.length >= options.maxLength) {
            await Tools.Files.write(retry,JSON.stringify({key,time:Date.now()}),false);
            return null;
        }
        const raw = JSON.stringify({chat,id,question,summary});
        await Tools.Files.write(name,raw,false);
        if ((await Tools.Files.read(name)).content === raw) return summary;
    } catch (_) { /* The verified original remains available for local summarization. */ }
    return null;
}
exports.cachedSummary = cachedSummary;
exports.save = save;

exports.boundary = boundary;
exports.label = label;

// The hook and the recall tool may run in separate JS contexts. Exchange only
// identifiers and counters, never conversation text, via per-chat files.
async function readState(chat,name) {
    try {
        const path=folder(chat)+"/"+name+".json";
        if (!(await Tools.Files.exists(path)).exists) return {};
        const raw=(await Tools.Files.read(path)).content;
        if (raw.length>131072) return {};
        const data=JSON.parse(raw);
        return data?.chat===chat ? data : {};
    } catch (_) { return {}; }
}
async function writeState(chat,name,data) {
    try {
        const dir=folder(chat);
        await Tools.Files.mkdir(dir,true);
        const r=await Tools.Files.write(dir+"/"+name+".json",JSON.stringify({...data,chat}),false);
        return r?.success!==false;
    } catch (_) { return false; }
}
exports.getPolicy = chat=>readState(chat,"policy-v2");
exports.putPolicy = (chat,data)=>writeState(chat,"policy-v2",data);
exports.receipts = async chat=>{
    const rows=(await readState(chat,"reads-v1")).rows;
    return Array.isArray(rows) ? rows.filter(r=>typeof r==="string" && /^[a-f0-9]{16}:[a-f0-9]{16}$/.test(r)).slice(-256) : [];
};
exports.recall = async (chat,params,estimate=false)=>{
    const result=await recall(chat,params);
    if (estimate || params.action==="index") return result;
    const ids=params.action==="read" ? (result.text && result.kind!=="official" ? [result.id] : []) :
        (String(params.query||"").trim() ? result.hits.filter(h=>h.kind!=="official").map(h=>h.id) : []);
    if (ids.length) {
        const prev=await exports.receipts(chat);
        const nonce=label(Date.now()+"-"+Math.random());
        const rows=prev.concat(ids.map(id=>nonce+":"+id)).slice(-256);
        await writeState(chat,"reads-v1",{rows});
    }
    return result;
};
