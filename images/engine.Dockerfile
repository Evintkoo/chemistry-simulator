# The two workers, built and checked from this full clone, and the scheduler that runs them.
# Pins match architecture/versions.json.
ARG PYTHON=python@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f
ARG UBUNTU=ubuntu@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09
ARG NODE=node@sha256:25b3eb23a00590b7499f2a2ce939322727fcce1b15fdd69754fcd09536a3ae2c
ARG DENO=denoland/deno@sha256:8d24854de78a79c56e74b49aa4c5996c60e1fe3730efba8fbdd2692c582e6e29

# Before anything expensive: AVX2, disk and memory.
FROM ${PYTHON} AS check
COPY tools/build.py tools/release_start.py /check/
RUN python3 /check/release_start.py --build-check && touch /checked

FROM ${UBUNTU} AS build
ARG TARGETARCH
COPY --from=check /checked /tmp/checked
# Only so that apt can reach the snapshot service; the package below replaces this file.
COPY --from=check /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY images/ubuntu-snapshot.txt /tmp/ubuntu-snapshot
# A dated snapshot, so that two builds get the same clang.
RUN printf 'Types: deb\nURIs: https://snapshot.ubuntu.com/ubuntu/%s\nSuites: noble noble-updates noble-security\nComponents: main universe\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n' \
      "$(cat /tmp/ubuntu-snapshot)" > /etc/apt/sources.list.d/ubuntu.sources \
    && apt-get -o Acquire::Check-Valid-Until=false update \
    && apt-get install -y --no-install-recommends ca-certificates clang git python3 \
    && rm -rf /var/lib/apt/lists/*
COPY architecture/versions.json tools/release_fetch_blood.py /opt/fetch/
RUN python3 /opt/fetch/release_fetch_blood.py --arch "$TARGETARCH" --dest /opt/blood --versions /opt/fetch/versions.json \
    && test -x /opt/blood/blood \
    && test -s /opt/blood/std-store/sysroot.k2
ENV PATH=/opt/blood:$PATH
WORKDIR /repo
COPY . .
RUN test -d .git || { echo "a full git clone is required (not a worktree or a ZIP)" >&2; exit 1; }
# The image does not build unless the new binaries pass the reference suites.
RUN BLOOD_CPU=generic python3 tools/build.py bmat bqchem \
    && mkdir -p /opt/workers \
    && cp "dist/bin/linux-$TARGETARCH/bmat" "dist/bin/linux-$TARGETARCH/bqchem" /opt/workers/ \
    && python3 tools/release_references.py --bmat /opt/workers/bmat --bqchem /opt/workers/bqchem \
         --root . --out /opt/workers/references.json \
    && python3 -c 'import sys; sys.path.insert(0, "tools"); import build; print(build.git_value(build.ROOT))' > /opt/workers/commit

FROM ${NODE} AS deps
RUN npm install -g pnpm@12.11.2
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages packages
COPY apps apps
RUN pnpm install --frozen-lockfile --prod --filter @bstudio/scheduler...

FROM ${DENO} AS runtime
USER root
ENV DENO_DIR=/opt/deno-cache DENO_NO_UPDATE_CHECK=1
WORKDIR /app
COPY deno.json deno.lock package.json pnpm-workspace.yaml ./
COPY --from=deps /repo/node_modules node_modules
COPY --from=deps /repo/packages packages
COPY --from=deps /repo/apps/scheduler apps/scheduler
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY database/migrations database/migrations
COPY images/healthcheck.ts images/workers.json ./
COPY --from=build /opt/workers /opt/workers
# /work initialises the disk-backed volume: workers may pass through it, not list it.
# The two commands after it fail the build if a worker does not run on this base image.
RUN prlimit --version && du --version > /dev/null \
    && install -d -m 0711 /work \
    && install -d -m 2770 -o 1000 -g 1000 /data \
    && /opt/workers/bmat version \
    && /opt/workers/bqchem basis --name sto-3g --elements 1 > /dev/null \
    && deno cache --frozen apps/scheduler/src/main.ts healthcheck.ts
ENTRYPOINT ["deno"]
CMD ["run", "--cached-only", "--env-file=/secrets/db.env", "-A", "apps/scheduler/src/main.ts"]

# The scientific gates on the very binaries built above (tools/release_gates.py). Not shipped:
# compose.yaml stops at `runtime`. Runs with `docker run --network none`.
FROM build AS gates
RUN apt-get -o Acquire::Check-Valid-Until=false update \
    && apt-get install -y --no-install-recommends python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/uv \
    && /opt/uv/bin/pip install --no-cache-dir uv==0.13.1
# Outside the tree, so that the commit is not "-dirty". The versions and hashes are those of uv.lock.
RUN UV_PROJECT_ENVIRONMENT=/opt/venv UV_PYTHON_INSTALL_DIR=/opt/python /opt/uv/bin/uv sync --locked
# heavy.py passes through: the host holds the machine lock.
ENV BSTUDIO_HEAVY=1 PATH=/opt/venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1
ENTRYPOINT ["/opt/venv/bin/python", "/repo/tools/release_gates_run.py"]
