#!/usr/bin/env bash
# Runs the headset player's own tests on every template, without a headset.
# Needs Godot: PXR_GODOT, or PXR_TOOLCHAIN from scripts/setup-toolchain.sh.
set -uo pipefail
cd "$(dirname "$0")/.."
TOOLS="${PXR_TOOLCHAIN:-$HOME/.promptxr/toolchain}"
export GODOT="${PXR_GODOT:-$TOOLS/godot/godot}"
[ -x "$GODOT" ] || { echo "Godot was not found at $GODOT" >&2; exit 1; }
WORK="$(mktemp -d)"; export WORK
trap 'rm -rf "$WORK"' EXIT
npx tsx scripts/build-fixtures.ts >/dev/null || exit 1
one() {
  npx tsx scripts/stage-native.ts "$1" "$WORK/$1" >/dev/null || return 1
  "$GODOT" --headless --path "$WORK/$1" --import >"$WORK/$1.log" 2>&1
  XR_RUNTIME_JSON=/none timeout 100 "$GODOT" --headless --xr-mode off --path "$WORK/$1" -s tests/selftest.gd >>"$WORK/$1.log" 2>&1
  local code=$?
  if [ $code -ne 0 ] || grep -qE 'SCRIPT ERROR|Parse Error' "$WORK/$1.log"; then echo "FAIL $1"; tail -40 "$WORK/$1.log"; return 1; fi
  echo "PASS $1: $(grep -E 'checks' "$WORK/$1.log" | tail -1)"
}
export -f one
printf '%s\n' museum showroom nature education puzzle | xargs -P 3 -I{} bash -c 'one {}'
