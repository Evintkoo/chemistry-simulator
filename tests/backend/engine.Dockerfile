# Test image of the backend: the pinned Deno base plus what the tests start.
# DENO_IMAGE is `images.deno` of architecture/versions.json; tests/backend/run.py passes it.
ARG DENO_IMAGE
FROM ${DENO_IMAGE}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
# Both come with the base image; fail the build here if they ever do not.
RUN prlimit --version && du --version
