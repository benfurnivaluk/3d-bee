# PromptXR Studio

Describe a VR experience, refine it in a visual editor, and build a real Meta Quest app (APK) that works offline.

Create project → describe → generate → configure → preview → build for Quest → download → install

![The editor](docs/editor.png)

## Start

You need Node.js 22.12 or newer. Building Quest apps also needs Linux x86_64, or Docker.

```bash
npm ci
npm start            # opens on http://localhost:4000 with a sample museum
```

This works without any account or key: a built-in generator turns prompts into scenes. For free-form AI prompts, copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`.

To build Quest apps on this computer (Linux), install the native tools once, about 4 GB:

```bash
sudo apt-get install -y openjdk-17-jdk-headless curl unzip
bash scripts/setup-toolchain.sh
npm run worker:doctor   # says what is missing, if anything
```

On Windows or macOS, or for a server, use Docker: see [docs/SETUP.md](docs/SETUP.md).

## What has been tested

The path from prompt to a signed, downloaded APK is tested, including in a clean container. **No app from this studio has run on a physical headset yet**, and AI generation has only been tested against a stand-in for the provider. [docs/VALIDATION.md](docs/VALIDATION.md) lists every check and what is still open.

## Documentation

| | |
|---|---|
| [Set-up](docs/SETUP.md) | Local, Docker, AI key, signing keys, settings |
| [Deployment](docs/DEPLOYMENT.md) | Running it for a team, HTTPS, VR in the headset browser, backups |
| [Install on Meta Quest](docs/INSTALL.md) | For people who have never installed a test app |
| [Architecture](docs/ARCHITECTURE.md) | Parts, versions, how to extend |
| [Scene format](docs/SCHEMA.md) | The versioned schema and its conventions |
| [Meta store](docs/STORE.md) | What a store release needs beyond this studio |
| [Validation report](docs/VALIDATION.md) | What was tested and how |

## Commands

| Command | What it does |
|---|---|
| `npm start` | Server, web app and build worker |
| `npm run dev` | The same with live reload, on port 5173 |
| `npm test` | Schema, server and worker tests |
| `npm run typecheck` | TypeScript check |
| `npm run test:native` | The headset player's tests on every template (needs Godot) |
| `npm run test:e2e` | The whole product in a browser, including a real APK (needs Playwright with Chromium) |
| `npm run library` | Regenerate the built-in models, textures and sounds |
| `npm run schema:json` | Regenerate `packages/schema/experience.schema.json` |

## Not included

Multiplayer, complex AI characters, mixed reality, hand tracking and AI-made 3D models are not part of this version. The app never offers them as if they were.
