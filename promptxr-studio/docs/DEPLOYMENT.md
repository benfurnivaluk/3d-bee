# Deployment

The studio is made for one person or one trusted team. Everyone who signs in shares one password and sees every project. It has no user accounts, so do not open it to the public.

## What to set

| Setting | Why |
|---|---|
| `HOST=0.0.0.0` | Lets other computers connect. By default only the same computer can |
| `STUDIO_PASSWORD` | Asks for a password. Shared preview links work without it |
| `STUDIO_PUBLIC_URL` | The address used in share links |
| `PXR_WORKER_TOKEN` | A long random value: `openssl rand -hex 24` |
| `PXR_APP_ID_PREFIX` | Your own domain, reversed |

## HTTPS

Browsers only allow VR on a secure address, and the password needs protection on the way, so use HTTPS for anything beyond your own computer.

- **Behind a proxy.** Keep `HOST=127.0.0.1` and let Caddy, nginx or your cloud's load balancer handle the certificate. With Caddy: `studio.example.com { reverse_proxy 127.0.0.1:4000 }`. Allow request bodies of at least 60 MB for uploads, and more for APKs if the worker connects through the proxy.
- **Directly.** Set `STUDIO_TLS_CERT` and `STUDIO_TLS_KEY`.

## Preview in the headset's browser

1. Set up HTTPS and `STUDIO_PUBLIC_URL`.
2. In the editor: Preview → Share → Create link.
3. Open the link in the headset's browser and choose **Enter VR**.

This is a browser preview, not the installed app. Performance and details can differ. It has not been tried in a headset browser yet.

## Containers

`compose.yaml` starts the studio and one worker, and opens port 4000 on this computer only. Set `STUDIO_BIND=0.0.0.0` to open it to the network. Use one worker unless all of them share the same signing keys.

## Backups

Back up two things:

- the studio data (`STUDIO_DATA`, or the `studio-data` volume): database, uploads, thumbnails and builds. Stop the server first, or use SQLite's backup command
- the worker's `keys` folder (in the `worker-state` volume) and your release key

## Updating

Stop both services, back up, install the new version, run `npm ci && npm run build`, and start again. The database updates itself on start. Every project records its schema version, and a newer studio must bring a migration for older ones (see [SCHEMA.md](SCHEMA.md)).
