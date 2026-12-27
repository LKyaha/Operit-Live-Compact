"use strict";
// Run against the fully patched Android tree before Gradle packages the assets.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const main = path.resolve(process.argv[2] || ".", "app/src/main");
const read = name => fs.readFileSync(path.join(main, name), "utf8");
const host = read("java/com/ai/assistance/operit/api/chat/EnhancedAIService.kt");
assert.doesNotMatch(host, /工具使用：优先选择|长文查全或汇总|file_converter:convert_file|For document reading, stop/);
const metadata = name => read("assets/packages/" + name + ".js").split("*/", 1)[0];
const converter = JSON.parse(metadata("file_converter").split("METADATA")[1]);
const convert = converter.tools.find(tool => tool.name === "convert_file");
for (const lang of ["zh", "en"]) {
  assert.match(converter.description[lang], /TXT/);
  assert.match(convert.description[lang], /code_runner:run_python/);
}
const runner = metadata("code_runner");
const python = runner.match(/name:\s*run_python\s+description:\s*\{([^}]+)\}/)[1];
assert.equal(python.match(/enumerate\(f, 1\)/g)?.length, 2);
assert.equal(python.match(/install_python_packages/g)?.length, 2);
console.log("Package instructions verified in both locales, no document prompt in chat service");
