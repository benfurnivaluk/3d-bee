# Set-up

## On one computer

```bash
npm ci
npm start                 # server, web app and build worker on http://localhost:4000
npm start -- --no-worker  # without the build worker
```

Projects, uploads and builds are kept in `data/studio`. Worker files are kept in `data/worker`.

Settings go in `.env` (copy `.env.example`, which explains each one). `.env` is ignored by git.

## Building Quest apps

### Linux x86_64

```bash
sudo apt-get install -y openjdk-17-jdk-headless curl unzip
bash scripts/setup-toolchain.sh           # or give a folder, and set PXR_TOOLCHAIN to it
npm run worker:doctor
```

The script downloads Godot, its Android templates, the OpenXR vendors plugin and Google's Android tools, at the versions in `toolchain.env`, and checks each checksum. Google's own installer then adds the rest of the Android SDK. Running it accepts [Google's Android SDK licences](https://developer.android.com/studio/terms).

The first build also downloads Gradle and the Android libraries. The worker needs to reach `services.gradle.org`, `dl.google.com` and Maven Central. If Maven Central limits your downloads, set `PXR_MAVEN_MIRROR=https://maven-central.storage-download.googleapis.com/maven2/`.

Plan for 8 GB of memory and 10 GB of disk.

### Docker (Windows, macOS, Linux)

```bash
cp .env.example .env      # set PXR_WORKER_TOKEN and STUDIO_PASSWORD
docker compose up --build
```

Open http://localhost:4000. Any user name works, with your `STUDIO_PASSWORD`. The worker image is for x86_64. On Apple silicon it runs under emulation, which is slow and has not been tested.

### A worker on another machine

Run `npm run worker` there with `PXR_SERVER_URL` set to the studio's address and the same `PXR_WORKER_TOKEN` as the server. The worker only makes outgoing connections. Use https if the network is not private.

## AI generation

Set `ANTHROPIC_API_KEY` in `.env` and restart. The key stays on the server and is never sent to the browser or the build worker.

- Prompts and the current scene are sent to Anthropic when someone generates or asks for a change.
- The default model is Claude Opus 5.6 (`claude-opus-5-6`). It requires that your Anthropic organization allows 30-day data retention. If yours uses zero data retention, set `PROMPTXR_MODEL=claude-opus-5-5`.
- Server-side fallback is on: if the model declines a request, Anthropic may answer it with another model.
- The model can only answer with data that passes the scene schema. Invalid answers go back to it up to two times. Nothing it writes is run as code.
- If the provider fails, the app says so and offers the built-in generator.

## Signing

**Development builds** are signed with a key the worker makes on first use, in `data/worker/keys` (in Docker: the `worker-state` volume). Keep that folder. With a new key, headsets refuse updates until the old app is removed. The studio also stops a build if the key differs from the one used for the project before.

**Release builds** need your own key:

```bash
keytool -genkeypair -keystore release.keystore -storetype PKCS12 -alias release -keyalg RSA -keysize 2048 -validity 10000
```

Set `PXR_RELEASE_KEYSTORE`, `PXR_RELEASE_KEY_ALIAS` and `PXR_RELEASE_KEY_PASSWORD` for the worker. With Docker, also mount the file into the worker, for example with `volumes: ["./keys:/keys:ro"]`. Back up the key and its password somewhere safe and never commit them. Without them you can never update a released app.

Set `PXR_APP_ID_PREFIX`, for example `com.yourcompany.vr`, before you create projects you want to publish. A project's app identifier never changes afterwards.

## Problems

| Message | What to do |
|---|---|
| No build worker is connected | Start `npm start` without `--no-worker`, or check that the token is the same on both sides |
| The build worker is missing something | `npm run worker:doctor` names it |
| The Android library server is limiting downloads | Wait, or set `PXR_MAVEN_MIRROR` |
| The build ran out of memory | Give the worker 8 GB |
