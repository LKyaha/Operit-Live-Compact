// Mechanical ESM -> ToolPkg CommonJS conversion for the pinned, pure DSH modules.
// Reject unknown module syntax instead of executing downloaded code during sync.
const fs=require("node:fs"), path=require("node:path"), cp=require("node:child_process");
const hash=s=>require("node:crypto").createHash("sha256").update(s).digest("hex");
const names=["penro-presets.js","penro-estimators.js","penro-rates.js","penro-policy.js","penro-ids.js","plan.js","prune-marker.js","penro-structure-view.js","penro-json-fields.js","penro-tables.js","penro-revisions.js","penro-evidence.js","LICENSE","LICENSE-PENRO","NOTICE"];
const repo="Tranquillitatis-Lab/dsh-live-compact";
const root=path.resolve(__dirname,".."), lock=path.join(root,"upstream.json");
const pin=fs.existsSync(lock)?JSON.parse(fs.readFileSync(lock)):null;
const [mode="verify",ref,dir]=process.argv.slice(2);
function fetch(rev,name) {
    if (!/^[0-9a-f]{40}$/.test(rev)) throw Error("Full upstream SHA required");
    return dir ? fs.readFileSync(path.join(dir,name)) : cp.execFileSync("curl",
        ["--retry","3","-fsSL","--max-time","90","https://raw.githubusercontent.com/"+repo+"/"+rev+"/"+name]);
}
function convert(name,raw) {
    if (!name.endsWith(".js")) return raw;
    // Only the lossless JSON helpers run on Android. The other views require Node Buffer.
    if (name==="penro-structure-view.js") {
        const src=raw.toString(), start=src.indexOf("function pretty("), end=src.indexOf("export function tablePreview(");
        if(start<0 || end<=start) throw Error("Review structure view exports");
        raw=Buffer.from((src.slice(0,start)+src.slice(end)).replace("Object.hasOwn(base, key)","Object.prototype.hasOwnProperty.call(base, key)"));
    }
    // Extract pure source spans; the DSH vault and tool-event objects never enter QuickJS.
    const src=raw.toString();
    function span(from,to) {
        const a=src.indexOf(from), b=src.indexOf(to,a+1);
        if (a<0 || b<=a) throw Error("Review upstream boundary: "+from);
        return src.slice(a,b);
    }
    if (name==="penro-revisions.js") {
        raw=Buffer.from(span("import { jsonFields", "import { createHash")+
            span("const maxChars =", "// At most three")+
            span("function rows(", "function predecessor(")+
            span("function recordFields(", "function declaredText(")
              .replace("function observedText(before, after, file) {","export function observedText(before, after) {")
              .replace(/file \? .*? : tables\((before|after)\);/g,"tables($1);")
              .replace("offset: file?.b.offset","offset: undefined"));
        if (raw.includes("fileRows(")) throw Error("Review file revision adapter");
    }
    if (name==="penro-evidence.js") {
        raw=Buffer.from(span("import { numericTable", "from \"./penro-tables.js\";")+
            'from "./penro-tables.js";\n'+
            span("export function findEvidence(", "export async function linkedEvidence(")
              .replace("sessionKey, proofs, query", "sessionKey, proofs, query, loadBoundIngress"));
    }
    const keys=[];
    const text=raw.toString().replace(/^import (\{[^}]+\}) from "(\.\/[a-z-]+\.js)";$/gm,'const $1 = require("$2");')
        .replace(/^export \{ POLICY_PRIORS, SessionEstimators \} from ".\/penro-estimators.js";$/m,
            "Object.assign(exports,{POLICY_PRIORS,SessionEstimators});")
        .replace(/^export \* from "(\.\/[a-z-]+\.js)";$/gm,'Object.assign(exports,require("$1"));')
        .replace(/^export (function|const|class) (\w+)/gm,(_,type,key)=>{keys.push(key);return type+" "+key;})
        .replaceAll("process.env","({})");
    if (/^\s*(import|export)\s/m.test(text)) throw Error("Review ESM changes in "+name);
    return Buffer.from('// Modified for Operit: CommonJS exports and no Node environment. See upstream.json.\n"use strict";\n'+text+
        "\nObject.assign(exports,{"+keys.join(",")+"});\n");
}
if(mode==="check"){
    const latest=cp.execFileSync("git",["ls-remote","https://github.com/"+repo+".git","HEAD"],{encoding:"utf8"}).split(/\s/)[0];
    console.log({pinned:pin.revision,latest});
    if(latest!==pin.revision) process.exitCode=2;
} else if(mode==="sync" || mode==="audit"){
    const revision=mode==="sync"?ref:pin.revision;
    const files={},generated={};
    for(const name of names){
        const raw=fetch(revision,name), output=convert(name,raw);
        files[name]={original:hash(raw),adapted:hash(output)};
        generated[name]=output;
        if(mode==="audit" && (files[name].original!==pin.files[name].original ||
            !output.equals(fs.readFileSync(path.join(root,"vendor",name))))) throw Error(name);
    }
    if(mode==="sync"){
        for(const name of names) fs.writeFileSync(path.join(root,"vendor",name),generated[name]);
        fs.writeFileSync(lock,JSON.stringify({repo,revision,files},null,2)+"\n");
    }
} else if(mode==="verify"){
    for(const name of names) if(hash(fs.readFileSync(path.join(root,"vendor",name)))!==pin.files[name].adapted) throw Error(name);
} else throw Error("expected verify, audit, check or sync");
