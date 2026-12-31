# Export and replay

Only finished runs can be exported. The export is a ZIP that the app builds in the background; download it within 24
hours, after which it is removed (export again if needed).

## What is in it

One folder `attempt-<id>/` per run:

- `config.json`: the exact bytes the engine was given.
- the result files: `manifest.json`, the arrays (`.bsar`) and diagnostics. A molecular dynamics run also holds
  `speeds.bsar`: the speed of every atom in every stored frame (f32, frames by atoms, in σ/τ), in the frame order of
  `positions.bsar`. Runs made before the engine stored it do not have it.
- `thermo.csv` or `scf_trace.csv`, chart files (`charts/*.svg`, `*.json`) and `report.md`. A report of a run that is
  not accepted starts with `PARTIAL`.
- `input/original` (your uploaded file), or only `input/original.sha256` if you marked it as not to be redistributed.

At the top: `citations.txt`, `checksums.sha256` (SHA-256 of every other file) and `REPLAY.md`.

## Check the files

On macOS or Linux, in the extracted folder:

```sh
shasum -a 256 -c checksums.sha256
```

## Replay a run

`REPLAY.md` gives, per run, the engine version, the SHA-256 of the engine binary, the command
(`bmat worker --in /in --out /out` or `bqchem worker ...`) and the request line. To replay:

1. Make a folder `in` holding `config.json` of the run. If the request lists inputs, add each input run's
   `manifest.json` and files under `in/inputs/<name>/`.
2. Run the worker of the same version with that folder, giving it the request line on standard input.
3. Compare the digests in the new `manifest.json` with those of the export.

The engines are inside the engine image:

```sh
docker compose cp engine:/opt/workers/bmat .
```

That is a Linux binary; run it in a Linux container. Replaying on the same binary is meant to give the same numbers;
results from another processor architecture can differ in the last digits.
