# ADR 06: integration of the real engines

Status: recorded on 2027-01-01 from the code, the git log and the two saved runs of `release/evidence/06/` (commit
`fc4d41d`, 2026-12-30). Those runs are older than any release candidate and are not release evidence.

## Memory headroom T_AS_HEADROOM stays 512 MiB

`limits.json`, 12 cases: the smallest `--as` that still ran each case was at most its estimate `memoryMib` plus 14.5 MiB
(`md 32768`: estimate 34, minimum 48.5), far inside the 512 MiB headroom. Peak RSS stayed below the estimate in every case.

## Kills never gave a false success

`kills.json`, seed 2018439430: 100 kills of worker, engine, app and Postgres; 0 violations, 0 invalid trials.

## Merge order (H1, program H7): waived

The owner ordered all work directly on `main` ("why u do it on the worktree, do it in main"), so the separate plan branches that
were to be merged in two orders never existed. `tests/integration/merge_order.py` and its tests remain; no result is claimed.

## `fixes.json` was not written

Plan 06 lists every fix it made in another plan's path, each with its failing seam test. Work on `main` was shared by many
agents and no commit marks itself as a seam fix (no message carries `(seam ...)`), so the list cannot be rebuilt from git
without guessing which commits were plan 06's and which test failed first. No `release/evidence/06/fixes.json` exists;
`tests/integration/check_fixes.py` has not been run against this history.
