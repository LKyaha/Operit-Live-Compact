// Modified for Operit: CommonJS exports and no Node environment. See upstream.json.
"use strict";
const { numericTable } = require("./penro-tables.js");
function findEvidence({ sessionKey, proofs, query, loadBoundIngress }) {
  let remaining = 256 * 1024, found;
  for (const proof of proofs) {
    const { text: raw, bytes } = loadBoundIngress(sessionKey, proof, remaining);
    remaining -= bytes;
    if (query === undefined) {
      if (proofs.length !== 1) return;
      const table = numericTable(raw);
      if (table?.complete) return { target: proof.target, seq: proof.seq, historical: true, rows: table.text };
      return;
    }
    const at = raw.indexOf(query);
    if (at < 0) continue;
    if (found || raw.indexOf(query, at + 1) >= 0) return;
    // Prefer a whole nearby JSON object when possible, with no interpretation
    // of its field names. Otherwise return a bounded literal source slice.
    let record;
    const left = raw.lastIndexOf("{", at), right = raw.indexOf("}", at);
    if (left >= 0 && right >= at + query.length && right - left < 384) {
      const text = raw.slice(left, right + 1);
      if (!text.includes("\n")) {
        try { JSON.parse(text); record = { start: left, text }; } catch {}
      }
    }
    const lineStart = raw.lastIndexOf("\n", at - 1) + 1;
    const lineEnd = raw.indexOf("\n", at);
    let start = record?.start ?? Math.max(lineStart, at - 96);
    let end = record ? start + record.text.length : Math.min(lineEnd < 0 ? raw.length : lineEnd, at + query.length + 160);
    if (start && /[\uDC00-\uDFFF]/.test(raw[start])) start--;
    if (end < raw.length && /[\uD800-\uDBFF]/.test(raw[end - 1])) end++;
    let line = 1;
    for (let i = 0; i < lineStart; i++) if (raw[i] === "\n") line++;
    found = { target: proof.target, seq: proof.seq, line, historical: true,
      column: start - lineStart, matchColumn: at - lineStart, text: raw.slice(start, end) };
  }
  return found;
}


Object.assign(exports,{findEvidence});
