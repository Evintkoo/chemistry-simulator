# ADR 0001: Blood capability probes

Status: **no GO / NO-GO table**. Written on 2027-01-01 from the code; the plan-01 probe run left no saved result
(`release/evidence/01/` holds no probe output), so this record decides nothing by measurement.

## What exists

- `apps/blood-probe` reports; `tools/check_probes.py` judges one target (`macos-arm64`, `linux-arm64`, `linux-amd64`).
- Probes and what passes: arguments round trip; `math` within the ULP limits of `ULP_LIMITS`; arrays; atomic file replace;
  chunked stdin with a cap; NDJSON lines with f64 bit patterns; SHA-256 against `hashlib`; allocation refused over the budget,
  and a failing exit without it; cancel acknowledgement; trap exit 101 with empty stdout; BLAS product; CPU flags on amd64.
- Pinned compiler: Blood 0.0.27, commit `635fdfc3b31d20361847ba01d5da6d3fd8193937` (`architecture/versions.json`).

## The spike questions of plan 01

| Q | Question | Answered by | Recorded answer |
|---|---|---|---|
| Q1 | Does `std.Json` round-trip f64 bit-exactly? | `judge_ndjson` | none saved |
| Q2 | What happens on an allocation above physical limits? | `judge_alloc_unchecked` | none saved |
| Q3 | Are `exp`, `ln`, `erf` bit-identical across targets? | `judge_math` on three targets | none saved |
| Q4 | Does `Stdio.write_out` reach the pipe before exit without a flush? | `judge_ndjson` | none saved |
| Q5 | Does the built amd64 binary run in the emulated container? | `judge_cpu` | none saved |

The engines were then built on Blood and have their own tests. That is not the probe and is not counted as one.

## To close this record

Run `python3 tools/check_probes.py --target <each target>`, keep its output under `release/evidence/01/probes/`, and fill the table.

BLOCKED by design (plan 01): the CI workflow is not proven by this record. Native x86-64 hardware is plan 09 part B.
