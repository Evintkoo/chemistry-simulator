# Backup, restore, upgrade and undo

Simulations, runs and uploaded files live in Docker volumes on your computer. Backups are stored in another volume on the
same disk, so **copy them out** if you want to survive a lost disk. `docker compose down -v` erases both.

## Back up

The app may keep running.

```sh
docker compose run --rm ops backup
```

It prints the backup's name, for example `20261230T101500000000Z-manual`. A backup is a folder with the database
dump, the stored files and a manifest with their SHA-256 digests.

```sh
docker compose run --rm ops list
docker compose run --rm ops verify <name>
```

## When a stored file is lost or damaged

A backup still completes, and so do a restore and the automatic backup before an upgrade: stopping would also stop the
repair. `ops backup` and `ops verify` then end with exit code 3, say the backup is INCOMPLETE, and name each missing or
damaged file with the SHA-256 it should have. The same list is in the backup's `manifest.json` under `damaged`.

To repair, [restore](#restore) a backup that was complete (`ops verify <name>` says `is complete`). Restore first saves
the current data, incomplete or not, and then puts the missing and changed files back. It never deletes a backup. Keep
your last complete backup until you have a newer complete one. A restored incomplete backup also ends with exit code 3.

## Copy a backup out, and back

```sh
docker compose cp app:/backups/<name> .
```

To put a folder back into the backup volume, for example on a new computer:

```sh
docker compose --profile ops create ops
docker compose --profile ops cp ./<name> ops:/backups/
```

## Restore

Restore replaces the data with that of the backup. It first verifies the backup, then saves the current data as a
`pre_restore` backup, then swaps the database in one transaction. It refuses while the app or the engine is connected.

```sh
docker compose stop app engine
docker compose run --rm ops restore <name>
docker compose up -d
```

## Upgrade

```sh
git pull
docker compose up -d
```

When the new version needs to change the database, a `pre_upgrade` backup is made and verified first. If stored files
are already missing or damaged, the upgrade goes on and `docker compose logs preflight` shows a WARNING with the list;
repair as above with an earlier complete backup. If the backup
fails, nothing is changed and the app does not start (see [troubleshooting](troubleshooting.md), backup_failed). Runs
in progress during an upgrade are marked Stopped early; choose Run again.

## Undo an upgrade

```sh
docker compose down
git checkout <old tag>
docker compose run --rm ops restore <name of the pre_upgrade backup>
docker compose up -d
```

Without the restore, the old version refuses to start on the newer database (`schema_newer`).

## Remove old backups

Backups are never deleted for you, and they keep data you have since deleted in the app.

```sh
docker compose run --rm ops delete <name>
```
