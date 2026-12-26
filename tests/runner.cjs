"use strict";
// Offline fixture. No real package indexes, user profiles or mobile data.
const fs=require("node:fs"), path=require("node:path"), os=require("node:os");
const {spawnSync}=require("node:child_process");
const assert=require("node:assert/strict");
const home=fs.mkdtempSync(path.join(os.tmpdir(),"operit-env-"));
const bin=home+"/bin", venv=home+"/.code_runner/py";
fs.mkdirSync(bin);
function shell(cmd) {
    const r=spawnSync("/bin/bash",["--noprofile","--norc","-c",cmd.replaceAll("/tmp/temp_script.py",home+"/demo.py")],
        {cwd:home,encoding:"utf8",timeout:60000,env:{HOME:home,PATH:bin+":/usr/bin:/bin",PIP_NO_INDEX:"1",PIP_DISABLE_PIP_VERSION_CHECK:"1",npm_config_offline:"true",npm_config_audit:"false",npm_config_fund:"false"}});
    return {exitCode:r.status,output:r.stdout+r.stderr};
}
let reply;
const commands=[];
global.Tools={System:{terminal:{hiddenExec:async cmd=>{commands.push(cmd);return shell(cmd)}}}};
global.complete=x=>{reply=x};
const runner=require(path.resolve(process.argv[2]));
async function invoke(name,params){
    reply=null;
    await runner[name](params);
    return reply;
}
async function main(){
    for(const [name,exe] of Object.entries({node:process.execPath,python3:process.env.TEST_PYTHON,npm:process.env.TEST_NPM})) fs.symlinkSync(exe,bin+"/"+name);
    fs.writeFileSync(bin+"/pnpm","#!/bin/sh\nexit 127\n",{mode:0o755});
    assert.equal(shell('python3 -m venv --without-pip "$HOME/.code_runner/py"').exitCode,0);
    assert.notEqual(shell(venv+"/bin/python -m pip --version").exitCode,0);
    fs.writeFileSync(venv+"/keep.txt","keep");
    const results=[];
    const start=commands.length;
    const probePython=await invoke("run_python",{script:"print(\"it's ready\")\n# EOF"});
    results.push(["pip-free Python in one call",probePython.success && probePython.data==="it's ready" && commands.length===start+1]);
    let r=await invoke("install_python_packages",{packages:"pip>=20"});
    results.push(["pip repair + constraints",r.success && fs.existsSync(venv+"/keep.txt") && !fs.existsSync(home+"/=20")]);
    r=await invoke("run_python",{script:'import sys, os, pip, shutil; assert os.environ["VIRTUAL_ENV"]==sys.prefix and shutil.which("python").startswith(sys.prefix); print("0 failed",sys.prefix)'});
    results.push(["python runtime",r.success && r.data.includes(venv)]);
    const local=home+"/dummy";
    fs.mkdirSync(local);
    fs.writeFileSync(local+"/package.json",'{"name":"offline-demo","version":"1.0.0","main":"index.js"}');
    fs.writeFileSync(local+"/index.js",'module.exports=42');
    r=await invoke("install_node_packages",{packages:"file:"+local});
    results.push(["npm fallback",r.success]);
    r=await invoke("run_javascript_node",{script:'console.log(require("offline-demo"))'});
    results.push(["node import",r.success && r.data==="42"]);
    fs.writeFileSync(home+"/.code_runner/node/pnpm-lock.yaml","fixture");
    const mismatch=await invoke("install_node_packages",{packages:"file:"+local});
    results.push(["preserve lockfiles",!mismatch.success && mismatch.message.includes("pnpm-lock.yaml")]);
    const rust=home+"/.cargo/bin";
    fs.mkdirSync(rust,{recursive:true});
    fs.writeFileSync(rust+"/rustc","#!/bin/sh\necho rustc\n",{mode:0o755});
    fs.writeFileSync(rust+"/cargo","#!/bin/sh\necho cargo\n",{mode:0o755});
    const probe=commands.find(c=>c.includes("pip install")).split("\n").slice(0,-1).join("\n");
    results.push(["Rust PATH fixture",shell(probe+"\nrustc --version && cargo --version").exitCode===0]);
    console.log(results);
    assert(results.every(x=>x[1]));
}
main().finally(()=>fs.rmSync(home,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1});
