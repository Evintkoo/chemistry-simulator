# B-Mat and B-QChem Studio

A scientific workbench that runs on your own computer, in Docker, with two editions:

- **B-Mat**: Lennard-Jones molecular dynamics, Monte Carlo and relaxation in reduced units.
- **B-QChem**: closed-shell restricted Hartree-Fock for molecules of H to Ne.

The engines are written in [Blood](https://github.com/anomalyco/blood). There is one user, no login, and the app is
reachable only from the computer it runs on.

## Requirements

- Docker with Docker Compose 2.39.3 or newer, and git. Nothing else is installed on your computer.
- An arm64 processor, or an x86-64 processor with AVX2 (Intel from about 2013, AMD from about 2015; some later
  Pentium and Celeron models lack it).
- At least 3584 MiB of memory given to Docker, and 12 GiB of free disk space in Docker to build.

Platform notes: [macOS](docs/user/macos.md), [Windows](docs/user/windows.md), [Linux](docs/user/linux.md).

## Start

```sh
git clone <url> bstudio
cd bstudio
docker compose up -d
```

Use a full git clone, not a ZIP download. The first start builds everything from source and takes a long while; no
time is printed here because none has been measured yet. Then open <http://localhost:8080>.

## Stop

`docker compose down` stops the app. Your data stays.

**`docker compose down -v` erases your data and all backups.** There is no way to get them back.

## Documentation

- [Quickstart](docs/user/quickstart.md)
- [Backup and upgrade](docs/user/backup-upgrade.md)
- [Troubleshooting](docs/user/troubleshooting.md)
- [Models and units](docs/user/models-and-units.md) and [limitations](docs/user/limitations.md)
- [Export and replay](docs/user/export-replay.md)
- [Error codes](docs/user/errors.md)
- [Privacy and retention](docs/user/privacy-retention.md)
- [Known issues](docs/user/known-issues.md)

## Licence

No licence has been chosen yet. Until one is, you have no permission to copy, change or redistribute this source
beyond what the law gives you anyway.
