#!/bin/sh
set -eu
cd "$(dirname "$0")"
node scripts/vendor.cjs verify
node test.cjs
name="Operit-Live-Compact-$(node -p "require('./manifest.json').version").toolpkg"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
zip -Xq "$tmp/build.zip" manifest.json main.js evidence.js archive.js recall.js policy.js upstream.json vendor/*.js vendor/LICENSE vendor/LICENSE-PENRO vendor/NOTICE
unzip -t "$tmp/build.zip"
unzip -q "$tmp/build.zip" -d "$tmp/pkg"
if [ -n "${OPERIT_RUNNER:-}" ]; then
  node test.cjs "$tmp/input.json"
  node "$OPERIT_RUNNER" --source "$tmp/pkg" --kind prompt_finalize --event before_send_to_model --payload "@$tmp/input.json" --config-dir "$tmp/config" > "$tmp/output.json"
  node test.cjs "$tmp/input.json" "$tmp/output.json"
fi
cp "$tmp/build.zip" "$name"
