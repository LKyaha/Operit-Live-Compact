// Run with an isolated v1.3.5 checkout including its own dev dependencies.
import fs from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import adapted from "../vendor/penro-revisions.js";
import tables from "../vendor/penro-tables.js";
import fields from "../vendor/penro-json-fields.js";
const lock=JSON.parse(fs.readFileSync(new URL("../upstream.json",import.meta.url)));
const base=fs.realpathSync(process.argv[2]);
const url=f=>pathToFileURL(path.join(base,f)).href;
for(const name of Object.keys(lock.files)) {
    const file=fs.readFileSync(path.join(base,name));
    assert.equal(createHash("sha256").update(file).digest("hex"),lock.files[name].original,name);
}
// Expose the private upstream observation function without changing its body.
const hook=registerHooks({load(id,ctx,next){
    const item=next(id,ctx);
    if(id===url("penro-revisions.js")) return {...item,source:item.source.toString()+"\nexport {observedText};"};
    return item;
}});
const revisions=await import(url("penro-revisions.js"));
const original=await import(url("penro-tables.js"));
const index=await import(url("penro-json-fields.js"));
hook.deregister();
let count=0;
for(const size of [8,50,500,2000]) {
 const a=Array.from({length:size},(_,i)=>'{"index":'+i+',"n":1.000,"unit":"\\u006dm"}');
 for(const v of ['9007199254740993','-0','1.100e-6','0.123456789012345678901']) {
    const b=a.slice(); b[size>>1]=b[size>>1].replace("1.000",v);
    for(const wrap of [x=>'['+x+']', x=>'{"data":{"rows":['+x+']},"rate":2.00}']) {
        const before=wrap(a), after=wrap(b);
        assert.deepEqual(fields.jsonFields(after),index.jsonFields(after));
        assert.deepEqual(tables.numericTable(after),original.numericTable(after));
        assert.deepEqual(adapted.observedText(before,after),revisions.observedText(before,after));
        assert.deepEqual(adapted.tableDelta(before,after),revisions.tableDelta(before,after));
        count+=4;
    }
 }
}
console.log(count,"upstream output comparisons passed");
