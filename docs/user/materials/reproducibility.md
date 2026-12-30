# Replaying and repeating a run

## Export

Choose Export on a run page. The page shows the SHA-256 of the ZIP file; check that the file you downloaded has the same one.

The ZIP holds, for each run, a folder `attempt-<id>` with `config.json`, the result arrays (`.bsar`), `manifest.json`, CSV files, charts and a report, and at the top `citations.txt`, `checksums.sha256` and `REPLAY.md`.

## Check the files

In the unpacked folder:

```sh
shasum -a 256 -c checksums.sha256
```

## Replay

`REPLAY.md` names the engine version, the worker digest, the command and the request line. Use the worker binary with that digest.

1. Put the run's `config.json` in an input folder.
2. Run `bmat worker --in <input folder> --out <empty folder>` and write the request line to its standard input.
3. The arrays in the output folder are byte for byte those of the export.

A changed `config.json` no longer matches the digest in the request, and the worker ends with `config_digest_mismatch`. A run that used other runs as inputs also needs their manifests, at the paths the request names.

## Repeat

Submitting the same recipe again gives the same `config_sha256` and, with the same worker, the same summary values. Any change of a setting, such as the time step, gives another `config_sha256`.
