# Error codes

## Request errors

The app shows these with a trace id; search for the id in `docker compose logs app`.

| Code | HTTP | Meaning |
|---|---|---|
| `validation` | 400 | the request or a value in it is malformed |
| `forbidden` | 403 | the request came from another host name or origin; open the app at `localhost` |
| `not_found` | 404 | no such simulation, run or file, or its simulation was deleted |
| `conflict` | 409 | the data changed elsewhere (another tab), or the action does not fit the current state |
| `payload_too_large` | 413 | the upload, request or export is over its limit |
| `scientific_validation` | 422 | the atoms or the setup break a rule of the model; the message names the field |
| `unsupported` | 422 | a valid request for something the engines do not do |
| `queue_full` | 429 | 64 runs are queued, or free disk space is too low for another |
| `integrity` | 500 | a stored file does not match its digest; restore a backup |
| `unavailable` | 503 | a part of the app is not ready; try again, then check the health page |

## Engine errors

A failed run carries one of these.

| Code | Meaning |
|---|---|
| `invalid_shape` | a field is missing, has the wrong size or is out of range |
| `invalid_units` | the units do not fit the kind of simulation |
| `invalid_cell` | the box is not a positive orthorhombic cell |
| `overlapping_atoms` | two atoms are too close |
| `non_finite` | a number became infinite or undefined; for dynamics, try a smaller time step |
| `budget_exceeded` | the run needs more memory than its budget |
| `incompatible_checkpoint` | the checkpoint does not belong to this configuration or engine |
| `unsupported_model` | the engine does not support this model or action |
| `invalid_electronic_state` | the charge and multiplicity do not give a closed shell |
| `singular_overlap` | the basis functions are linearly dependent for this molecule |
| `config_digest_mismatch` | the configuration changed after it was recorded |
| `input_integrity` | an input of the run is missing or damaged |
| `io_error` | the engine could not read or write its files |

## Run errors set by the platform

| Code | Meaning |
|---|---|
| `start_failed` | the engine could not be started |
| `wall_timeout` | the run passed its time limit (one hour) and was marked interrupted |
| `worker_killed` | the engine process was stopped from outside; choose Run again |
| `oom_killed` | the run ran out of memory |
| `disk_exceeded` | the run wrote more than its estimate allows |
| `protocol_violation` | the engine sent something the platform does not accept |
| `worker_trap` | the engine stopped on an internal check |
| `artifact_mismatch` | the files the engine reported do not match what it wrote |
| `commit_failed` | the result could not be stored |
| `attempts_exhausted` | an export failed three times |
