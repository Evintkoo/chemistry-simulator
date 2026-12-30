# Spike: branch coverage for Blood 0.0.27 (2026-12-30)

Blood has no coverage tool. This prototype shows that one can be built. It is evidence for plan 10, not product code: paths point at a scratch folder.

1. `convert_and_run.py` copies a package, turns each `test "..." { }` into a public function `cov_test_N`, and writes a `main` that calls them. The copies are not named `*_tests.blood`, because Blood leaves such files out of programs.
2. It runs `blood --json check` and adds the `needs { }` and `fails { }` entries the compiler asks for, until the check is clean (2 rounds for the sample).
3. It builds once with `blood build --dev --symbols` and `BLOOD_CC` set to `clang` (a Python wrapper that must have that name). The wrapper adds a recorder call at the start of every block `bb_N` of our functions in the generated LLVM IR. The same IR carries line and column for each block.
4. Running the program writes every block it reaches, at once.

Result on `sample/`: private, generic, failing and service-using functions were all recorded with line numbers, and the missed blocks were the branches the tests skip (plus cleanup and trap blocks that Blood adds itself).

Tried first and given up: recording `blood test` directly. It finds the same blocks, but test builds carry no line numbers, and functions that only tests call are missing from any other build.
