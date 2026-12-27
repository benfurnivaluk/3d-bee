# Architecture

```
Browser                         Server (Node)                      Build worker (Linux)
apps/web   React editor  <-->   apps/server  API, projects,  <--   apps/worker  asks for builds,
packages/scene  Three.js        versions, uploads, AI, jobs        stages runtime/ + the scene,
                                SQLite + files on disk             runs Godot and Gradle,
              \___________ packages/schema: one format ________/    checks and returns the APK
```

| Folder | What it holds |
|---|---|
| `packages/schema` | Format, operations, interaction rules, checks and budgets, templates, built-in generator |
| `packages/scene` | Browser scene, preview player and WebXR |
| `apps/web` | Creator interface |
| `apps/server` | API, storage, imports, AI |
| `apps/worker` | Native build |
| `runtime` | Godot project of the headset player |
| `library` | Built-in models, pictures and sounds. All made by `scripts/build-library.ts` for this project |

## Decisions

- **The headset app is data plus a fixed player.** Generated content never contains code. The player is the same for every project, so it can be tested once.
- **The worker pulls.** It needs no open port, and it can run on another machine. It never sees the AI key, and the server never sees the signing key.
- **"Completed" means a checked file.** After the build, the worker opens the APK and checks the signature, identifier, version, 64-bit code, VR settings, listed headsets and that the packed scene is identical to the one sent.
- **SQLite and a folder** instead of a database server and object storage: one team fits on one machine. All file access goes through `apps/server/src/store.ts`, so an S3 store can replace it.

## Versions

| Tool | Version | Pinned in |
|---|---|---|
| Node.js | 22.12 or newer | `package.json` |
| React, Three.js, Vite, TypeScript | 19.3.1, 0.188.0, 8.4.6, 7.1.2 | `package-lock.json` |
| Godot | 4.8 stable | `toolchain.env` |
| Godot OpenXR Vendors | 5.2.1 | `toolchain.env` |
| Android platform, build tools | 36, 36.1.0 (and 35.0.0 for Gradle) | `toolchain.env` |
| App: minimum and target SDK | 32, 34 | `toolchain.env` |
| JDK | 17 or newer | checked by the worker |

## Performance budgets

`DEVICE_PROFILES` in `packages/schema/src/validate.ts` holds planning limits per scene for each quality preset. They are stricter than [Meta's guidance](https://developers.meta.com/vr/documentation/unity/unity-perf/) for Quest 3. They are not measurements: `verified` is `false` for both headsets.

What reduces the load: textures are resized and compressed for the headset (ASTC), uploaded models are cleaned and simplified in structure, equal objects share meshes, Godot makes levels of detail and culls what is out of view, foveated rendering is on, and dynamic shadows are off unless you turn them on.

## Extending

- **A template**: add it to `TEMPLATES` in `templates.ts`. Tests cover it by itself.
- **A library item**: add it to `scripts/build-library.ts`, or put a file in `library/` with an entry in `catalog.json`, including its licence.
- **A headset**: add a profile, enable it in `exportPresets` in `apps/worker/src/project.ts`, test on the device, and only then set `verified`.
- **AI-made models**: not included. It would be another source in the asset dialog that calls a provider on the server and passes the result through the same import checks as an upload.
