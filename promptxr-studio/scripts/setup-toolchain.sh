#!/usr/bin/env bash
# Installs the pinned Godot + Android toolchain used to build Quest apps.
# Usage: scripts/setup-toolchain.sh [folder]     (default: ~/.promptxr/toolchain)
# Needs: Linux x86_64, curl, unzip, a JDK 17 or newer, and about 4 GB of disk.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
[ -f "$HERE/toolchain.env" ] || HERE="$(dirname "$HERE")"
set -a; . "$HERE/toolchain.env"; set +a
DIR="${1:-${PXR_TOOLCHAIN:-$HOME/.promptxr/toolchain}}"
TMP="$DIR/.download"
for tool in curl unzip java keytool sha256sum sha512sum; do
  command -v "$tool" >/dev/null || { echo "Missing: $tool. Install it and run this again (JDK: apt-get install openjdk-17-jdk-headless)." >&2; exit 1; }
done
[ "$(uname -sm)" = "Linux x86_64" ] || { echo "This script supports Linux x86_64. On Windows or macOS, use the Docker worker (docs/SETUP.md)." >&2; exit 1; }
mkdir -p "$DIR" "$TMP"
fetch() { curl -fL --retry 4 --retry-delay 3 -sS -o "$TMP/$2" "$1"; }

GODOT_BASE="https://github.com/godotengine/godot/releases/download/${GODOT_VERSION}-${GODOT_CHANNEL}"
GODOT_ZIP="Godot_v${GODOT_VERSION}-${GODOT_CHANNEL}_linux.x86_64.zip"
TEMPLATES="Godot_v${GODOT_VERSION}-${GODOT_CHANNEL}_export_templates.tpz"

install_godot() {
  [ -x "$DIR/godot/godot" ] && return
  fetch "$GODOT_BASE/$GODOT_ZIP" "$GODOT_ZIP"
  (cd "$TMP" && grep " $GODOT_ZIP\$" SHA512-SUMS.txt | sha512sum -c - >/dev/null)
  mkdir -p "$DIR/godot" && unzip -qop "$TMP/$GODOT_ZIP" "${GODOT_ZIP%.zip}" > "$DIR/godot/godot.part"
  chmod +x "$DIR/godot/godot.part" && mv "$DIR/godot/godot.part" "$DIR/godot/godot"
  echo "Godot $GODOT_VERSION installed"
}
install_templates() {
  [ -f "$DIR/export_templates/android_source.zip" ] && return
  fetch "$GODOT_BASE/$TEMPLATES" "$TEMPLATES"
  (cd "$TMP" && grep " $TEMPLATES\$" SHA512-SUMS.txt | sha512sum -c - >/dev/null)
  mkdir -p "$TMP/tpl" && unzip -qoj "$TMP/$TEMPLATES" templates/version.txt templates/android_source.zip templates/android_debug.apk templates/android_release.apk -d "$TMP/tpl"
  mkdir -p "$DIR/export_templates" && mv "$TMP"/tpl/* "$DIR/export_templates/"
  echo "Godot Android export templates installed"
}
install_vendors() {
  [ -f "$DIR/godotopenxrvendors/plugin.gdextension" ] && return
  fetch "https://github.com/GodotVR/godot_openxr_vendors/releases/download/${VENDORS_VERSION}/godotopenxrvendorsaddon.zip" vendors.zip
  echo "$VENDORS_SHA256  $TMP/vendors.zip" | sha256sum -c - >/dev/null
  rm -rf "$TMP/vendors" && unzip -qo "$TMP/vendors.zip" -d "$TMP/vendors"
  mv "$TMP/vendors/asset/addons/godotopenxrvendors" "$DIR/godotopenxrvendors"
  echo "OpenXR vendors plugin $VENDORS_VERSION installed"
}
install_android() {
  local sdk="$DIR/android-sdk"
  [ -d "$sdk/build-tools/$ANDROID_BUILD_TOOLS" ] && [ -d "$sdk/build-tools/$GRADLE_BUILD_TOOLS" ] && [ -d "$sdk/platforms/android-$ANDROID_PLATFORM" ] && [ -d "$sdk/platform-tools" ] && return
  if [ ! -x "$sdk/cmdline-tools/latest/bin/sdkmanager" ]; then
    fetch "https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_BUILD}_latest.zip" cmdline.zip
    echo "$CMDLINE_TOOLS_SHA256  $TMP/cmdline.zip" | sha256sum -c - >/dev/null
    mkdir -p "$sdk/cmdline-tools" && unzip -qo "$TMP/cmdline.zip" -d "$TMP/cmdline"
    mv "$TMP/cmdline/cmdline-tools" "$sdk/cmdline-tools/latest"
  fi
  echo "Installing the Android SDK. Continuing accepts Google's SDK licences: https://developer.android.com/studio/terms"
  (yes || true) | "$sdk/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$sdk" --licenses >/dev/null 2>&1 || true
  "$sdk/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$sdk" "platform-tools" "build-tools;$ANDROID_BUILD_TOOLS" "build-tools;$GRADLE_BUILD_TOOLS" "platforms;android-$ANDROID_PLATFORM" >/dev/null 2>"$TMP/sdk.log" || { cat "$TMP/sdk.log" >&2; exit 1; }
  echo "Android SDK installed"
}

fetch "$GODOT_BASE/SHA512-SUMS.txt" SHA512-SUMS.txt
pids=()
for step in install_godot install_templates install_vendors install_android; do ($step) & pids+=($!); done
failed=0; for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
[ "$failed" = 0 ] || { echo "Set-up did not finish. Fix the problem above and run this again." >&2; exit 1; }
rm -rf "$TMP"
echo "Toolchain ready in $DIR"
echo "Set PXR_TOOLCHAIN=$DIR when you start the worker or run build-apk.sh, unless this is the default folder."
