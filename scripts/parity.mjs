// Run against a reviewed upstream checkout. Never execute unreviewed remote HEAD in CI.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import path from "node:path";
import {createRequire} from "node:module";
import fs from "node:fs";
import {createHash} from "node:crypto";
const require=createRequire(import.meta.url);
const lock=require("../upstream.json");
const source=process.argv[2];
if(!source) throw Error("Pass the pinned upstream source directory");
for(const [name,hashes] of Object.entries(lock.files)){
    assert.equal(createHash("sha256").update(fs.readFileSync(path.join(source,name))).digest("hex"),hashes.original);
}
const original=name=>import(pathToFileURL(path.resolve(source,name)).href);
const a=await original("penro-policy.js"), b=require("../vendor/penro-policy.js");
const pa=await original("plan.js"), pb=require("../vendor/plan.js");
let steps=0;
for(const preset of ["latest","paper-v1","experimental"]) for(const window of [8192,16384,131072]) for(const rates of [[1,1,1],[10,1,50]]){
    const cfg={rates,usableWindow:window,preset};
    const left=new a.PolicyController(cfg), right=new b.PolicyController(cfg);
    const nodes=[];
    for(let i=0;i<50;i++){
        if(i%7===0){left.onUserTurn();right.onUserTurn();}
        nodes.push({kind:i%7?"work":"user",id:String(i),tokens:i%7?1200:50,complete:true});
        const n=nodes.reduce((sum,t)=>sum+t.tokens,0);
        assert.deepEqual(left.decide(nodes,n),right.decide(nodes,n));
        const args=[rates,1,n,10,100*i,450,0.1,4096,380];
        assert.equal(a.shouldOffloadMeasuredIngress(...args),b.shouldOffloadMeasuredIngress(...args));
        steps++;
    }
}
for(const text of ["src/a.js:42\nTODO","[exit code: 1]","输出\n```js\nconst a=1;\n```"]){
    assert.deepEqual(pa.planText(text),pb.planText(text));
    assert.equal(pa.isToolFailure(text),pb.isToolFailure(text));
}
console.log("Parity OK",steps,"decision and ingress pairs");
