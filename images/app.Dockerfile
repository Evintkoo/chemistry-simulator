# The web app and the API. Pins match architecture/versions.json.
# `workers` is the engine image: references and commit of the very binaries that will run (R4).
ARG PYTHON=python@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f
ARG NODE=node@sha256:25b3eb23a00590b7499f2a2ce939322727fcce1b15fdd69754fcd09536a3ae2c
ARG DENO=denoland/deno@sha256:8d24854de78a79c56e74b49aa4c5996c60e1fe3730efba8fbdd2692c582e6e29

FROM ${PYTHON} AS check
COPY tools/build.py tools/release_start.py /check/
RUN python3 /check/release_start.py --build-check && touch /checked

FROM ${NODE} AS web
ARG APP_VERSION
COPY --from=check /checked /tmp/checked
RUN npm install -g pnpm@12.11.2
WORKDIR /repo
COPY . .
COPY --from=workers /opt/workers/commit /tmp/commit
RUN pnpm install --frozen-lockfile \
    && APP_VERSION="$APP_VERSION" APP_COMMIT="$(cat /tmp/commit)" pnpm --filter @bstudio/web build

FROM ${NODE} AS deps
RUN npm install -g pnpm@12.11.2
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages packages
COPY apps apps
RUN pnpm install --frozen-lockfile --prod --filter @bstudio/api...

FROM ${DENO} AS runtime
USER root
ENV DENO_DIR=/opt/deno-cache DENO_NO_UPDATE_CHECK=1
WORKDIR /app
COPY deno.json deno.lock package.json pnpm-workspace.yaml ./
COPY --from=deps /repo/node_modules node_modules
COPY --from=deps /repo/packages packages
COPY --from=deps /repo/apps/api apps/api
COPY apps/scheduler/package.json apps/scheduler/package.json
COPY apps/web/package.json apps/web/package.json
COPY database/migrations database/migrations
COPY images/healthcheck.ts ./
COPY --from=web /repo/apps/web/dist web
COPY --from=workers /opt/workers/references.json references.json
RUN install -d -m 2770 -o 1000 -g 1000 /data \
    && install -d -o 1000 -g 1000 /backups \
    && deno cache --frozen apps/api/src/main.ts healthcheck.ts
ENTRYPOINT ["deno"]
CMD ["run", "--cached-only", "--env-file=/secrets/db.env", "-A", "apps/api/src/main.ts"]
