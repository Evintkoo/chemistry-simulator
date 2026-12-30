# Start checks, backup and restore: Postgres client tools, Python and psycopg.
# Pins match architecture/versions.json.
ARG POSTGRES=postgres@sha256:6ffe8a1f493d046f17c6ba72238347d9b9c63bf90d1dd385ecee394942eaf8bc

FROM ${POSTGRES}
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*
COPY uv.lock /tmp/uv.lock
# psycopg at the version and hashes of uv.lock.
RUN python3 -c 'import tomllib; [print(p["name"] + "==" + p["version"], *("--hash=" + w["hash"] for w in p["wheels"])) for p in tomllib.load(open("/tmp/uv.lock", "rb"))["package"] if p["name"] in ("psycopg", "psycopg-binary", "typing-extensions")]' > /tmp/requirements.txt \
    && python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --no-deps --require-hashes -r /tmp/requirements.txt \
    && /opt/venv/bin/python -c 'import psycopg' \
    && rm /tmp/requirements.txt /tmp/uv.lock
ENV PATH=/opt/venv/bin:/usr/lib/postgresql/18/bin:$PATH PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY tools/build.py tools/backup.py tools/restore.py tools/release_start.py tools/release_verify.py tools/
COPY database/migrations database/migrations
# New named volumes take these owners: artifacts, backups, secrets.
RUN install -d -m 2770 -o 1000 -g 1000 /data \
    && install -d -o 1000 -g 1000 /backups \
    && install -d -m 0750 -o 999 -g 1000 /secrets
ENTRYPOINT ["python3", "/app/tools/backup.py"]
