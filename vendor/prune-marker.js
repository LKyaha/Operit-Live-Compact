// Modified for Operit: CommonJS exports and no Node environment. See upstream.json.
"use strict";
/**
 * DSH 官方工具结果修剪器插入的固定标记。
 * The host tool-result pruner inserts the marker as its own line. The bare
 * phrase also occurs inside source files, logs and tests that quote it, so
 * detection must require a whole line rather than a substring anywhere.
 */
const PRUNE_MARKER = "[... tool result middle pruned ...]";

/** Offsets of markers that occupy a whole line (the host pruner's format). */
function pruneMarkerPositions(text) {
  const positions = [];
  if (typeof text !== "string" || !text.includes(PRUNE_MARKER)) return positions;
  let offset = 0;
  for (const line of text.split("\n")) {
    const content = line.endsWith("\r") ? line.slice(0, -1) : line;
    if (content === PRUNE_MARKER) positions.push(offset);
    offset += line.length + 1;
  }
  return positions;
}

function hasPruneMarker(text) {
  return pruneMarkerPositions(text).length > 0;
}

Object.assign(exports,{PRUNE_MARKER,pruneMarkerPositions,hasPruneMarker});
