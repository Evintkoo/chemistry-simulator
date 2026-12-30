# Troubleshooting

`docker compose ps -a` shows which service stopped. `docker compose logs preflight` shows why a start was refused: a
`preflight_failed` line with a `reason`, and one sentence saying what to change. Each reason has a heading below.

## low_memory

Docker has less than 3584 MiB. Raise it: [macOS](macos.md) and [Windows](windows.md) notes say where. Then
`docker compose up -d`.

## low_disk

Less than 2 GiB is free for data (12 GiB to build). Free space or raise Docker's disk limit. `docker system df` shows
what Docker uses. Do not remove volumes of this project: they are your data and backups.

## schema_newer

The database was written by a newer version than the source you are running. Either go back to the newer source
(`git pull` or `git checkout <tag>`, then `docker compose up -d`), or go back in data too:

```sh
docker compose run --rm ops restore <name of a pre_upgrade backup>
```

## backup_failed

The backup that must precede a database change failed, so nothing was changed. `docker compose logs preflight` has a
`backup_failed` line with a `code`: `low_space` (free disk space, or delete old backups), `missing_object` or
`digest_mismatch` (a stored file is missing or damaged; run the old version again and check the health page),
`dump_failed` (the database could not be dumped; see `docker compose logs postgres`).

## database

The database does not answer, or does not accept the stored password. The password is in the `secrets` volume and the
data in the `pgdata` volume; the two belong together. If only the `secrets` volume was lost, either restore both
volumes from your own copy of them, or erase everything with `docker compose down -v` (this also erases backups, so
copy them out first: [backup and upgrade](backup-upgrade.md)).

## Docker is not installed

The shell prints `command not found: docker` (macOS), `docker: command not found` (Linux) or `The term 'docker' is not
recognized` (PowerShell). Install Docker Desktop, or Docker Engine on Linux.

## Docker is not running

`Cannot connect to the Docker daemon ... Is the docker daemon running?` Start Docker Desktop, or on Linux
`sudo systemctl start docker`.

## Compose is missing or too old

`docker: 'compose' is not a docker command`, or `docker compose version` shows less than 2.39.3. Update Docker Desktop,
or install the Compose plugin.

## Port already in use

`port is already allocated` or `address already in use`, naming 8080. Use another port:

```sh
BSTUDIO_PORT=8090 docker compose up -d
```

Your data is not affected.

## The build stops early

- "This computer's processor lacks AVX2, which the compiler needs": the app cannot run on this computer.
- A sentence about memory or free disk: see low_memory and low_disk above.
- "a full git clone is required": clone the repository with git instead of downloading a ZIP.
- A failing reference check: the engines built on your computer do not reproduce the reference values. Do not work
  around it; report it with the build output.

## The page loads but runs stay queued

`docker compose ps` should show `engine` as running and healthy. `docker compose logs engine` says why it is not. The
health page of the app shows the failed check.
