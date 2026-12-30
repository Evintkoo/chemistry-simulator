# Blood 0.0.27 build image for linux/arm64 and linux/amd64, used by tools/build.py.
# Pins match architecture/versions.json.
ARG UBUNTU=ubuntu@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09

FROM scratch AS archive-arm64
ADD --checksum=sha256:ad4bcbe4fe12e65ca046b0d20f3ee0da6071c7149c9a466cf1626da9133971a8 \
    https://github.com/anomalyco/blood/releases/download/v0.0.27/blood-0.0.27-linux-arm64.tar.gz /blood.tar.gz

FROM scratch AS archive-amd64
ADD --checksum=sha256:cf8ed8424b7a6bf28425c3464ba9f4d4c005bd0a3c424a14df612ece0e28878a \
    https://github.com/anomalyco/blood/releases/download/v0.0.27/blood-0.0.27-linux-x86_64.tar.gz /blood.tar.gz

FROM archive-${TARGETARCH} AS archive

FROM ${UBUNTU}
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates clang git python3 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=archive /blood.tar.gz /tmp/blood.tar.gz
RUN mkdir /opt/blood \
    && tar -xzf /tmp/blood.tar.gz -C /opt/blood \
    && rm /tmp/blood.tar.gz \
    && test -x /opt/blood/blood \
    && test -s /opt/blood/std-store/sysroot.k2
ENV PATH=/opt/blood:$PATH
