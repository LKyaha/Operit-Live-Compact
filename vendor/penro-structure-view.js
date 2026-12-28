// Modified for Operit: CommonJS exports and no Node environment. See upstream.json.
"use strict";
// Derived from Penro Loop v1.2.0 by Xiangjin Xie (muzhi-xie/penro-loop).
// Apache-2.0, see NOTICE and LICENSE-PENRO. Adapted for DSH Live Compact.

const lex = /"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g;

// Call only on validated JSON. A clipped token can look like a different
// number, or split an escape. Keep complete source tokens and mark the gap.
function jsonSample(text, limit) {
  if (text.length <= limit) return text;
  const mark = " … [partial]";
  let end = 0;
  // Bound lexing even if the first string is several megabytes. An open
  // quote at the cut is a gap in the token stream, not another value.
  for (const token of text.slice(0, limit + 1).matchAll(lex)) {
    if (text.slice(end, token.index).trim()) break;
    const next = token.index + token[0].length;
    if (next + mark.length > limit) break;
    end = next;
  }
  return text.slice(0, end) + mark;
}

// JSON.parse establishes validity and length, but Number and duplicate keys
// cannot round-trip. Locate the two outer separators without storing tokens.
function jsonArrayEdges(text, length) {
  if (!length) return "JSON array (0)";
  const start = text.indexOf("[") + 1, end = text.lastIndexOf("]");
  let firstEnd = end, lastStart = start, depth = 0, quoted = false;
  let separators = length - 1;
  for (let i = start; i < end && separators; i++) {
    const c = text[i];
    if (quoted && c === "\\") i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted) {
      if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") depth--;
      else if (!depth && c === ",") {
        if (firstEnd === end) firstEnd = i;
        lastStart = i + 1;
        separators--;
      }
    }
  }
  const first = jsonSample(text.slice(start, firstEnd).trim(), 500);
  const last = jsonSample(text.slice(lastStart, end).trim(), 500);
  return `JSON array (${length})\nFirst: ${first}\nLast: ${last}`;
}

function tablePreview(text, rows) {
  if (!Array.isArray(rows) || rows.length < 3 || rows.length > 4096 || text.length > 200000) return;
  const base = rows[0], matrix = Array.isArray(base);
  if (!base || typeof base !== "object") return;
  const width = matrix ? base.length : Object.keys(base).length;
  if (!width || width > 32) return;
  let variant;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || typeof row !== "object" || Array.isArray(row) !== matrix) return;
    if (matrix) {
      if (row.length > 32 || !row.every(v => typeof v === "number")) return;
      if (row.length === width) continue;
    } else {
      const keys = Object.keys(row);
      if (keys.length > 32 || !keys.some(key => typeof row[key] === "number")) return;
      if (keys.length === width && keys.every(key => Object.prototype.hasOwnProperty.call(base, key))) continue;
    }
    if (variant !== undefined || i === rows.length - 1) return;
    variant = i;
  }
  if (variant === undefined) return;

  // Reuse the JSON lexer, retaining only the original three source spans.
  let depth = 0, index = 0, start, first, last, sample;
  for (const token of text.matchAll(lex)) {
    const c = token[0];
    if (c === "[" || c === "{") {
      if (++depth === 2) start = token.index;
    } else if ((c === "]" || c === "}") && --depth === 1) {
      const current = index++;
      if (current !== 0 && current !== variant && current !== rows.length - 1) continue;
      const raw = text.slice(start, token.index + 1);
      if (raw.length > 320) return;
      if (current === 0) first = raw;
      else if (current === rows.length - 1) last = raw;
      else {
        let line = 1;
        for (let p = 0; p < start; p++) if (text[p] === "\n") line++;
        const column = start - text.lastIndexOf("\n", start - 1) - 1;
        sample = `Different ${matrix ? "width" : "keys"} [${variant}] (line ${line}, column ${column}): ${raw}`;
      }
    }
  }
  if (first && last && sample && index === rows.length)
    return `JSON array (${rows.length})\nFirst: ${first}\n${sample}\nLast: ${last}`;
}

Object.assign(exports,{jsonSample,jsonArrayEdges,tablePreview});
