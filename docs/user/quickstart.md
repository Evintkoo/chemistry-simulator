# Quickstart

You need Docker (with Docker Compose 2.39.3 or newer) and git. The processor must be arm64, or x86-64 with AVX2
(Intel from about 2013, AMD from about 2015; some later Pentium and Celeron models lack it). See the notes for
[macOS](macos.md), [Windows](windows.md) or [Linux](linux.md) first.

## Start

```sh
git clone <url> bstudio
cd bstudio
docker compose up -d
```

`<url>` is the address you were given for the source. Take a full clone: a ZIP download has no git history, and the
build stops with "a full git clone is required".

The first start builds three images from source and runs the reference checks on the engines it has just built. If a
reference check fails, the build fails and the app does not start. Later starts use the built images.

Then open <http://localhost:8080>.

## A first run

1. On the Home page, press **Run live** on an example.
2. Watch it on its run page. My simulations lists every simulation and its runs.
3. Read the result. A value is a result only when the run is marked Accepted; Partial and Not converged runs are
   labelled.
4. Export the run as a ZIP (see [export and replay](export-replay.md)).

## Stop, look, start again

- `docker compose down` stops the app. Data and backups stay in Docker volumes.
- **`docker compose down -v` erases data and backups.**
- `docker compose up -d` starts it again.
- `docker compose logs app` and `docker compose logs engine` show what happened.
- `docker compose logs preflight` says why a start was refused.

## Another port

If port 8080 is taken, choose another one and open that address instead:

```sh
BSTUDIO_PORT=8090 docker compose up -d
```

To keep it, put `BSTUDIO_PORT=8090` in a file named `.env` next to `compose.yaml`.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `BSTUDIO_PORT` | `8080` | port on `127.0.0.1` |
| `BSTUDIO_ENGINE_MEMORY` | `2304m` | memory limit of the engine container; a single run gets at most half of it by default |

## Next

[Backup and upgrade](backup-upgrade.md), [troubleshooting](troubleshooting.md).
