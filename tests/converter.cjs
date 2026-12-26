// Run the actual bundled converter with an isolated PATH. Never call system apt.
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const {spawnSync} = require("node:child_process");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const source = fs.readFileSync(process.argv[2], "utf8");
async function exercise(ext, mode) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"lc-doc-"));
  try {
    const pdf = ext === "pdf", pkg = pdf ? "poppler-utils" : "libreoffice-writer";
    const tool = pdf ? "pdftotext" : "libreoffice";
    const file = name => path.join(dir,name);
    const write = (name, text) => fs.writeFileSync(file(name), "#!/bin/sh\n"+text, {mode:0o755});
    for (const bin of ["mktemp","mv","rm","tr","wc","grep","cp","cat"]) {
      fs.symlinkSync(["/bin/","/usr/bin/"].map(d=>d+bin).find(p=>fs.existsSync(p)),file(bin));
    }
    write("dpkg-query",'test -e libreoffice && echo "install ok installed"');
    write("apt-get", 'echo "$@" >> calls\ncase "$*" in *update) exit 0;; esac\n' +
      (mode==="offline" ? "exit 100" : mode==="broken" ? "exit 0" : "mv available "+tool));
    write(mode==="ready" ? tool : "available",pdf ? "echo text" : 'echo text > "$6/input.txt"');
    const src = "sample ' test."+ext;
    if (mode!=="missing") fs.writeFileSync(file(src),"source");
    fs.writeFileSync(file("out.txt"),"original");
    let result;
    const exports={};
    const terminal = {hiddenExec: async command => {
      const run=spawnSync("/bin/bash",["-c",command],{cwd:dir,env:{PATH:dir},encoding:"utf8",timeout:5000});
      return {exitCode:run.status,output:run.stdout+run.stderr};
    }};
    vm.runInNewContext(source,{exports,Tools:{System:{terminal}},complete:r=>{result=r}});
    await exports.convert_file({input_path:src,output_path:"out.txt"});
    const ok=mode==="ready"||mode==="install";
    assert.equal(result.success,ok,JSON.stringify(result));
    assert.equal(fs.readFileSync(file("out.txt"),"utf8"),ok?"text\n":"original");
    const calls=fs.existsSync(file("calls"))?fs.readFileSync(file("calls"),"utf8").trim().split("\n"):[];
    assert.equal(calls.length,["missing","ready"].includes(mode)?0:2);
    if (calls.length) assert.ok(calls[1].endsWith("install "+pkg));
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
}
(async()=>{
  for(const ext of ["doc","pdf"])
    for(const mode of ["missing","ready","install","offline","broken"]) await exercise(ext,mode);
  console.log("Converter dependency checks passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
