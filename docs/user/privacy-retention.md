# Privacy and retention

- Everything stays in Docker volumes on your computer. The app is published on `127.0.0.1` only and is designed to
  make no connection to any other computer. Building it downloads the base images, packages and the compiler.
- There is no login: anyone who can use your computer, or Docker on it, can read the data.
- Logs hold identifiers, codes, counts and timings, never structures, coordinates, names or file names. They are capped
  at three files of 10 MiB per service.
- The diagnostics download (Preferences) lists the chosen runs' ids, states, error codes, run times and engine versions.
  It is saved to your computer; nothing is sent.

## Deleting

Deleting a simulation hides it at once and stops its queued and running runs. For 30 days you can restore it from the
My simulations page (Show: Deleted). After that its records are purged, and files no other run uses are removed.

**Backups keep deleted data** until you delete them yourself:

```sh
docker compose run --rm ops list
docker compose run --rm ops delete <name>
```

To erase everything, including backups:

```sh
docker compose down -v
```
