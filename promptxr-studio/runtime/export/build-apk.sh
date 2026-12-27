#!/usr/bin/env bash
# Builds this project into an APK for Meta Quest.
# Usage: ./build-apk.sh [output.apk]
# First run ./setup-toolchain.sh once. Set PXR_TOOLCHAIN if it is not in the default folder.
#
# Signing: a development key is created on the first run and kept in
# ~/.promptxr/project-key. To use your own key, set KEYSTORE, KEY_ALIAS and
# KEY_PASSWORD. Keep the key: a headset only accepts updates signed with it.
set -euo pipefail
cd "$(dirname "$0")"
. ./toolchain.env
TOOLS="${PXR_TOOLCHAIN:-$HOME/.promptxr/toolchain}"
OUT="$(realpath -m "${1:-experience.apk}")"
GODOT="$TOOLS/godot/godot"
[ -x "$GODOT" ] || { echo "The build tools were not found in $TOOLS. Run ./setup-toolchain.sh first." >&2; exit 1; }
JAVA_BIN="$(command -v javac || true)"
[ -n "$JAVA_BIN" ] || { echo "Install JDK 17 or newer first." >&2; exit 1; }
export JAVA_HOME="${JAVA_HOME:-$(dirname "$(dirname "$(realpath "$JAVA_BIN")")")}"
export ANDROID_HOME="$TOOLS/android-sdk"

if [ -z "${KEYSTORE:-}" ]; then
  KEYS="$HOME/.promptxr/project-key"; mkdir -p "$KEYS"; chmod 700 "$KEYS"
  KEYSTORE="$KEYS/development.keystore"; KEY_ALIAS=development
  if [ ! -f "$KEYSTORE" ]; then
    (umask 077; head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$KEYS/password")
    KEY_PASSWORD="$(cat "$KEYS/password")" keytool -genkeypair -keystore "$KEYSTORE" -storetype PKCS12 -storepass:env KEY_PASSWORD -keypass:env KEY_PASSWORD \
      -alias development -keyalg RSA -keysize 2048 -validity 10950 -dname "CN=PromptXR Development" >/dev/null 2>&1
  fi
  KEY_PASSWORD="$(cat "$KEYS/password")"
fi
export GODOT_ANDROID_KEYSTORE_DEBUG_PATH="$KEYSTORE" GODOT_ANDROID_KEYSTORE_DEBUG_USER="$KEY_ALIAS" GODOT_ANDROID_KEYSTORE_DEBUG_PASSWORD="$KEY_PASSWORD"

# A private engine profile, so your own Godot settings are not touched.
PROFILE="$PWD/.profile"
export XDG_CONFIG_HOME="$PROFILE/config" XDG_DATA_HOME="$PROFILE/share" XDG_CACHE_HOME="$PROFILE/cache"
mkdir -p "$XDG_CONFIG_HOME/godot" "$XDG_DATA_HOME/godot/export_templates"
touch "$PROFILE/.gdignore"
ln -sfn "$TOOLS/export_templates" "$XDG_DATA_HOME/godot/export_templates/$GODOT_VERSION.$GODOT_CHANNEL"
printf '[gd_resource type="EditorSettings" format=3]\n\n[resource]\nexport/android/java_sdk_path = "%s"\nexport/android/android_sdk_path = "%s"\n' "$JAVA_HOME" "$ANDROID_HOME" > "$XDG_CONFIG_HOME/godot/editor_settings-$GODOT_VERSION.tres"

mkdir -p addons
[ -d addons/godotopenxrvendors ] || cp -r "$TOOLS/godotopenxrvendors" addons/
# Godot 4.8 aborts on exit if it finds the plugin during the first import, so list it beforehand.
[ -f .godot/extension_list.cfg ] || { mkdir -p .godot; echo "res://addons/godotopenxrvendors/plugin.gdextension" > .godot/extension_list.cfg; }
if [ ! -f android/.build_version ]; then
  mkdir -p android/build
  unzip -qo "$TOOLS/export_templates/android_source.zip" -d android/build
  touch android/build/.gdignore
  echo "$GODOT_VERSION.$GODOT_CHANNEL" > android/.build_version
fi
MANIFEST=android/build/src/main/AndroidManifest.xml
grep -q android.hardware.vr.headtracking "$MANIFEST" || sed -i '0,/<application/s//<uses-feature android:name="android.hardware.vr.headtracking" android:version="1" android:required="true" \/>\n\n    <application/' "$MANIFEST"

rm -f "$OUT"
"$GODOT" --headless --path . --import
"$GODOT" --headless --path . --export-debug MetaQuest "$OUT"
[ -f "$OUT" ] || { echo "The build did not produce an app. Read the messages above." >&2; exit 1; }
"$ANDROID_HOME/build-tools/$ANDROID_BUILD_TOOLS/apksigner" verify "$OUT"
echo "Built $OUT"
