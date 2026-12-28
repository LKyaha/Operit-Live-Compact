// Modified for Operit: CommonJS exports and no Node environment. See upstream.json.
"use strict";
const { jsonFields } = require("./penro-json-fields.js");
const maxChars = 200000;
function rows(text) {
  if (typeof text !== "string" || text.length > maxChars || !text.isWellFormed() ||
      text[0] !== "[" || !text.endsWith("]")) return;
  let length;
  try { length = JSON.parse(text).length; } catch { return; }
  if (!length) return text === "[]" ? [] : undefined;
  if (length > 8192) return;
  const values = [];
  let depth = 0, quoted = false, start = 1;
  for (let i = 1; i < text.length - 1; i++) {
    const c = text[i];
    if (quoted && c === "\\") i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted) {
      if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") depth--;
      else if (!depth && c === ",") {
        values.push(text.slice(start, i));
        start = i + 1;
      }
    }
  }
  values.push(text.slice(start, -1));
  if (values.length === length) return values;
}

// All start offsets refer to the original array. Walk it once so inserts
// cannot shift the coordinates of later replacements.
function splice(values, changes) {
  const output = [];
  let cursor = 0;
  for (const { start, remove, insert } of changes) {
    output.push(...values.slice(cursor, start), ...insert);
    cursor = start + remove;
  }
  return output.concat(values.slice(cursor));
}

function applyDelta(text, changes) {
  return "[" + splice(rows(text), changes).join(",") + "]";
}

// A unique literal row is a resynchronization point, not an object ID.
// Repeated rows can still match in place. The final reconstruction check
// is mandatory even when a single alignment looks obvious.
function differences(a, b) {
  const positions = new Map();
  let endA = a.length, endB = b.length;
  while (endA && endB && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  for (let j = 0; j < endB; j++) positions.set(b[j], positions.has(b[j]) ? -1 : j);
  const changes = [];
  let i = 0, j = 0;
  while (i < endA || j < endB) {
    if (i < endA && j < endB && a[i] === b[j]) { i++; j++; continue; }
    const start = i, current = j;
    while (i < endA) {
      const match = positions.get(a[i]);
      if (match >= current) { j = match; break; }
      const parallel = current + i - start;
      if (parallel < endB && a[i] === b[parallel]) { j = parallel; break; }
      // Repeated lines have no unique anchor. Prefer the suffix alignment,
      // then try a short local shift with two more matching literals.
      if (match === -1 && i + 2 < endA) {
        const fits = at => at >= current && at + 2 < endB && a[i] === b[at] &&
          a[i + 1] === b[at + 1] && a[i + 2] === b[at + 2];
        const right = i + endB - endA;
        if (fits(right)) { j = right; break; }
        let aligned;
        for (let shift = 1; shift <= 8 && aligned == null; shift++) {
          if (fits(parallel + shift)) aligned = parallel + shift;
          else if (fits(parallel - shift)) aligned = parallel - shift;
        }
        if (aligned != null) { j = aligned; break; }
      }
      i++;
    }
    if (i === endA) j = endB;
    changes.push({ start, current, remove: i - start, insert: b.slice(current, j) });
  }
  return changes;
}

function tableDelta(before, after) {
  return verifiedEdits(rows(before), after);
}

function verifiedEdits(a, after) {
  const b = rows(after);
  if (!a || !b) return;
  const changes = differences(a, b);
  if ("[" + splice(a, changes).join(",") + "]" === after) return changes;
}

function recordFields(text, fields) {
  const data = new Map(), scalars = new Map();
  for (const [path, { start, end }] of fields) {
    const literal = text.slice(start, end);
    if (text[start] === "[") {
      const values = rows(literal);
      data.set(path, values);
      if (literal.length > fieldThreshold || !values?.length || values.length > 16 ||
          !values.every(value => /^\s*[-0-9]/.test(value))) continue;
    }
    scalars.set(path, literal);
  }
  return { data, scalars, fields, text };
}

function absentPaths(before, after, raw) {
  const absent = new Set();
  for (const path of before.keys()) if (!after.has(path)) absent.add(path);
  // The leaf index omits object containers. A change to {} or to another
  // object is not an absence. Use parsed keys only, never parsed values.
  function visit(object, parent) {
    if (!object || typeof object !== "object" || Array.isArray(object)) return;
    for (const key of Object.keys(object)) {
      if (!absent.size) break;
      const path = parent + "[" + JSON.stringify(key) + "]";
      absent.delete(path);
      visit(object[key], path);
    }
  }
  if (absent.size) visit(JSON.parse(raw), "$");
  return [...absent].sort();
}

function tables(raw) {
  const text = raw.trim().replace(/\r?\n\[exit code: 0\]$/, "").trimEnd();
  if (text.startsWith("[")) return { kind: "array", data: new Map([["", rows(text)]]) };
  if (!text.startsWith("{")) return;
  const fields = jsonFields(text);
  if (fields) {
    const record = recordFields(text, fields);
    if (record.data.size) return { kind: "object", ...record };
    return;
  }
  const lines = text.split("\n");
  if (lines.length > 8192 || lines.length < 2) return;
  try {
    if (lines.every(line => line.trimStart().startsWith("{") && JSON.parse(line)))
      return { kind: "ndjson", data: new Map([["", lines]]) };
  } catch { /* Mixed logs are not a table. */ }
}

const fieldThreshold = 192;
const maxItems = 24;

// For unequal edit spans, position alone cannot identify a predecessor.
// Compare the literal layout (including units and strings), masking only
// validated number tokens. A layout must occur once on *each* side.
function uniqueLayouts(rows) {
  const positions = new Map();
  for (const [i, raw] of rows.entries()) {
    const fields = jsonFields(raw, true);
    if (!fields) continue;
    let cursor = 0, layout = "";
    for (const { start, end } of fields.values()) {
      if (!/[-0-9]/.test(raw[start])) continue;
      layout += raw.slice(cursor, start) + "#";
      cursor = end;
    }
    if (!cursor) continue;
    layout += raw.slice(cursor);
    positions.set(layout, positions.has(layout) ? -1 : i);
  }
  return positions;
}

function alignRows(previous, current) {
  const old = uniqueLayouts(previous), aligned = new Map();
  for (const [layout, i] of uniqueLayouts(current)) {
    const j = old.get(layout);
    if (i >= 0 && j >= 0) aligned.set(i, previous[j]);
  }
  return aligned;
}

// A path identifies a literal in the current row, not a business object.
function* changedFields(item, before, after, shifted) {
  // Short rows already fit verbatim. Spell out which keys are no longer
  // present without exposing a stale value or inferring a business deletion.
  if (after.length <= fieldThreshold) {
    const old = jsonFields(before), current = jsonFields(after);
    if (old && current) for (const path of absentPaths(old, current, after))
      yield { item, field: path.slice(1), absent: true };
    return;
  }
  const a = jsonFields(before, true), b = jsonFields(after, true);
  if (!a || !b) return;
  if (shifted) {
    // Identical shapes without a single surviving literal are insufficient.
    let anchored = false;
    for (const [path, { start, end }] of b) {
      const old = a.get(path);
      if (old && before.slice(old.start, old.end) === after.slice(start, end)) { anchored = true; break; }
    }
    if (!anchored) return;
  }
  // Give named fields (including units or state) a chance before a large
  // series of changed numeric elements. Never expose the previous value.
  let named;
  const context = [];
  if (before.trimStart().startsWith("{") && after.trimStart().startsWith("{")) {
    const aFields = jsonFields(before), bFields = jsonFields(after);
    if (!aFields || !bFields) return;
    const prior = recordFields(before, aFields), latest = recordFields(after, bFields);
    named = latest.scalars;
    const parents = new Set();
    const parent = path => path.slice(0, path.lastIndexOf('["'));
    for (const [path, value] of named) {
      if (prior.scalars.get(path) === value) continue;
      parents.add(parent(path));
      yield { item, field: path.slice(1) + " " + value };
    }
    for (const path of absentPaths(aFields, bFields, after))
      yield { item, field: path.slice(1), absent: true };
    for (const [path, value] of named) {
      if (prior.scalars.get(path) === value && parents.has(parent(path)))
        context.push(path.slice(1) + " " + value);
    }
  }
  for (const field of context) yield { item, field };
  for (const [path, { start, end }] of b) {
    if (named?.has(path) || named?.has(path.slice(0, path.lastIndexOf("[")))) continue;
    const old = a.get(path);
    if (!old || !/[-0-9]/.test(after[start]) || !/[-0-9]/.test(before[old.start])) continue;
    const value = after.slice(start, end);
    if (value !== before.slice(old.start, old.end)) yield { item, field: path.slice(1) + " " + value };
  }
}

// Only send current literals. A scalar is context, not metadata inferred from
// its name. Prioritize new/changed fields, then short, unchanged context.
function envelope(before, after) {
  const previous = before.scalars, current = after.scalars;
  const required = [], optional = [];
  const absent = absentPaths(before.fields, after.fields, after.text);
  let missing = absent.length > 0;
  for (const [path, value] of current) {
    const changed = previous.get(path) !== value;
    (changed ? required : optional).push({ path, value });
  }
  const order = (a, b) => a.value.length - b.value.length || byPath(a, b);
  const items = [];
  let size = 0;
  const candidates = [...required.sort(order), ...absent.map(path => ({ path })), ...optional.sort(order)];
  for (const { path, value } of candidates) {
    const changed = previous.get(path) !== value || value === undefined;
    const line = value === undefined ? `Not in current result: ${path}`
      : `${changed ? "Field" : "Context"} ${path} ${value}`;
    if (line.length > 1024 || size + line.length > 4096 || items.length >= maxItems) {
      if (changed) missing = true;
      continue;
    }
    size += line.length;
    items.push({ place: path, line, primary: changed });
  }
  return { items, changed: required.length > 0 || absent.length > 0, missing };
}

function byPath(a, b) {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

function* changedRows({ base, edits, offset, path }) {
  let primary = true;
  for (const { start, current, remove, insert } of edits) {
    const shifted = remove !== insert.length;
    const aligned = shifted && remove > 0 && insert.some(row => row.length > fieldThreshold)
      ? alignRows(base.slice(start, start + remove), insert) : undefined;
    for (const [i, literal] of insert.entries()) {
      const place = offset ? `line ${offset + current + i}` : `${path}[${current + i}]`;
      const previous = shifted ? aligned?.get(i) : base[start + i];
      yield { place, literal, previous, shifted, primary };
      primary = false;
    }
  }
}

// Apply the worker limits after interleaving both rows and their fallback
// fields. A single busy table (or a single wide row) must not take all slots.
function* roundRobin(sources) {
  const active = new Set(sources);
  while (active.size) {
    for (const source of active) {
      const result = source.next();
      if (result.done) active.delete(source);
      else yield result.value;
    }
  }
}

function currentRows(groups) {
  let count = 0, size = 0, alternatives = 0, omitted;
  const items = [], streams = [], fields = [];
  for (const group of groups.sort(byPath)) {
    const n = group.edits.reduce((sum, edit) => sum + edit.insert.length, 0);
    count += n;
    if (n && streams.length <= maxItems) streams.push(changedRows(group));
  }
  for (const { place, literal, previous, shifted, primary } of roundRobin(streams)) {
    if (items.length === maxItems) { omitted = place; break; }
    const item = { place, primary, fields: [] };
    items.push(item);
    if (literal.length <= 1024 && size + literal.length <= 4096) {
      item.line = place + " " + literal;
      size += literal.length;
    }
    if (previous != null && (literal.length > fieldThreshold ||
        (previous.trimStart().startsWith("{") && literal.trimStart().startsWith("{"))))
      fields.push(changedFields(item, previous, literal, shifted));
  }
  for (const { item, field, absent } of roundRobin(fields)) {
    if (field.length > 1024 || size + field.length > 8192) continue;
    const line = (absent ? "Not in current result: " : "") + item.place + field;
    item.fields.push(line);
    if (absent && item.line) item.line += "\n" + line;
    size += field.length;
    if (++alternatives === maxItems) break;
  }
  return { items, count, omitted };
}

function observedText(before, after) {
  const a = tables(before);
  const b = tables(after);
  if (!a || !b || a.kind !== b.kind) return;
  const groups = [];
  // Compare each exact path independently. A missing table or a changed
  // short vector cannot invalidate verified observations of its siblings.
  let skipped = a.data.size !== b.data.size, fewer = 0, matched = false;
  for (const [path, values] of b.data) {
    const base = a.data.get(path);
    if (!base || !values) { skipped = true; continue; }
    matched = true;
    if (a.scalars?.has(path) && b.scalars.has(path)) continue;
    const edits = differences(base, values);
    if (!edits.length) continue;
    const rebuilt = splice(base, edits);
    if (rebuilt.length !== values.length || !rebuilt.every((s, i) => s === values[i])) return;
    const changed = edits.reduce((sum, edit) => sum + Math.max(edit.insert.length, edit.remove), 0);
    if (changed > Math.min(base.length, values.length) / 4) { skipped = true; continue; }
    fewer += base.length - values.length;
    groups.push({ base, edits, path, offset: undefined });
  }
  if (!matched) return;
  const fields = b.scalars && envelope(a, b);
  if (!groups.length && !fields?.changed) return;
  const header = "Current rows vs previous observation (not a version claim)." +
    (fewer > 0 ? ` ${fewer} fewer rows.` : "");
  return { header, skipped: skipped || fields?.missing, context: fields?.items, ...currentRows(groups) };
}


Object.assign(exports,{applyDelta,tableDelta,observedText});
