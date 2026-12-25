#!/bin/sh
# Run inside Operit's local Ubuntu terminal. No package installs, config edits,
# task data, environment dumps or network probes.
check() {
  label=$1
  shift
  if "$@" >/dev/null 2>&1; then
    printf '%s OK\n' "$label"
  else
    printf '%s unavailable\n' "$label"
  fi
}
check python3 python3 --version
check system-pip python3 -m pip --version
check venv-support python3 -c 'import venv, ensurepip'
check runner-python "$HOME/.code_runner/py/bin/python" -c 'import sys;sys.exit(sys.prefix==sys.base_prefix)'
check runner-pip "$HOME/.code_runner/py/bin/python" -m pip --version
check node node --version
check npm npm --version
check pnpm command -v pnpm
check cc command -v cc
check rustc command -v rustc
check cargo command -v cargo
PATH="$PATH:${CARGO_HOME:-$HOME/.cargo}/bin:$HOME/.local/bin:${PNPM_HOME:-$HOME/.local/share/pnpm}"
export PATH
check corrected-pnpm command -v pnpm
check corrected-rustc command -v rustc
check corrected-cargo command -v cargo
if [ -f "$HOME/.code_runner/node/pnpm-lock.yaml" ]; then echo 'runner pnpm-lock.yaml'; fi
if [ -f "$HOME/.code_runner/node/package-lock.json" ]; then echo 'runner package-lock.json'; fi
