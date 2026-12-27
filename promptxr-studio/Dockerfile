# syntax=docker/dockerfile:1
# Two images from one file:  --target studio (web app and server), --target worker (builds Quest apps)
FROM node:22-bookworm-slim AS base
WORKDIR /studio
ENV NODE_ENV=production
COPY package.json package-lock.json .npmrc ./
COPY packages/schema/package.json packages/schema/
COPY packages/scene/package.json packages/scene/
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY apps/worker/package.json apps/worker/
RUN npm ci --include=dev --no-audit --no-fund
COPY tsconfig.json toolchain.env ./
COPY packages packages
COPY library library
COPY runtime runtime
COPY scripts scripts

FROM base AS studio
COPY apps apps
RUN npm run build && mkdir -p /data && chown node:node /data
ENV HOST=0.0.0.0 PORT=4000 STUDIO_DATA=/data
USER node
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--import", "tsx", "apps/server/src/main.ts"]

FROM base AS worker
RUN apt-get update && apt-get install -y --no-install-recommends openjdk-17-jdk-headless curl unzip ca-certificates fontconfig && rm -rf /var/lib/apt/lists/*
# Building this image accepts Google's Android SDK licences: https://developer.android.com/studio/terms
RUN bash scripts/setup-toolchain.sh /opt/toolchain
COPY apps/worker apps/worker
RUN mkdir -p /state && chown node:node /state
ENV PXR_TOOLCHAIN=/opt/toolchain PXR_WORKER_STATE=/state PXR_SERVER_URL=http://studio:4000
USER node
# Keep this volume: it holds the development signing key and the Gradle cache.
VOLUME /state
CMD ["node", "--import", "tsx", "apps/worker/src/main.ts"]
