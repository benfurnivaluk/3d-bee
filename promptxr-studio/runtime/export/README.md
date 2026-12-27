# {{TITLE}}

This is an editable Godot project exported from PromptXR Studio. It is source code, not an installable app.

## What is inside

- `experience/experience.json`: your scenes, objects, text, interactions and settings
- `experience/assets/`: the models, pictures and sounds the experience uses
- `ASSETS.md`: where each asset came from and its licence
- `scripts/`, `main.tscn`: the headset player that reads `experience.json`
- `export_presets.cfg`: Android settings for Meta Quest. The app identifier is `{{APP_ID}}`
- `setup-toolchain.sh`, `build-apk.sh`, `toolchain.env`: the build scripts and the exact tool versions
- `LICENSES.md`: licences of the third-party software

## Build the app (Linux x86_64)

1. Install a JDK 17 or newer, `curl` and `unzip`.
2. Run `./setup-toolchain.sh`. It downloads Godot, the OpenXR plugin and the Android SDK (about 4 GB when unpacked).
3. Run `./build-apk.sh`. The result is `experience.apk`.
4. With the headset connected and developer mode on, run `adb install -r experience.apk`.

On Windows or macOS, open the project in the Godot version named in `toolchain.env`, install its Android export templates and the Godot OpenXR Vendors plugin, then use Project > Export.

## Updates

Apps built here are signed with a key made on your computer, not with the studio's key. A headset refuses an update signed with a different key, so uninstall the studio's build before you install this one, or change `package/unique_name` in `export_presets.cfg`. Raise `version/code` for every update.

## Preview on a computer

Open the project in Godot and press Play. Without a headset it runs in a window: hold the right mouse button to look, use the arrow keys to move, and click to select.
