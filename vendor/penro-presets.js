// Modified for Operit: CommonJS exports and no Node environment. See upstream.json.
"use strict";
// Derived from Penro Loop v1.2.0 by Xiangjin Xie (muzhi-xie/penro-loop).
// Apache-2.0, see NOTICE and LICENSE-PENRO. Adapted for DSH Live Compact.

const DEFAULT_ACTIVE_WORK_HYSTERESIS = 2;

const lightModel = { preset: "latest", lambda: 2, fidelityContract: true };

const fidelityContract = [
  "Preserve the latest request and all binding constraints.",
  "Keep exact names, numbers, units and source references.",
  "Distinguish observations from assumptions and proposals.",
  "Record unresolved questions, failures and next actions.",
  "Check original evidence before correcting a fact.",
].join("\n");

function resolvePreset(value = ({}).PENRO_PRESET ?? "latest") {
  if (value === "vnext") return "latest";
  if (value === "latest" || value === "paper-v1" || value === "experimental") return value;
  throw Error("Unknown preset. Choose latest, vnext, experimental or paper-v1.");
}

function policySettings(options = {}, defaultLambda = 1) {
  const preset = resolvePreset(options.preset);
  if (preset === "paper-v1")
    return { preset, lambda: 1, activeWorkHysteresis: DEFAULT_ACTIVE_WORK_HYSTERESIS, rentCost: undefined };
  const { lambda, conservatism, rentCost, activeWorkHysteresis = DEFAULT_ACTIVE_WORK_HYSTERESIS } = options;
  if (!Number.isFinite(activeWorkHysteresis) || activeWorkHysteresis <= 0)
    throw Error("Invalid activeWorkHysteresis: expected a positive finite number");
  if (lambda !== undefined && conservatism !== undefined && lambda !== conservatism)
    throw Error("Conflicting conservatism and lambda");
  const multiplier = conservatism ?? lambda ?? defaultLambda;
  if (!Number.isFinite(multiplier) || multiplier <= 0) throw Error("Invalid conservatism");
  if (rentCost !== undefined && typeof rentCost !== "function") throw Error("Invalid rentCost");
  return { preset, lambda: multiplier, activeWorkHysteresis, rentCost };
}

Object.assign(exports,{DEFAULT_ACTIVE_WORK_HYSTERESIS,lightModel,fidelityContract,resolvePreset,policySettings});
