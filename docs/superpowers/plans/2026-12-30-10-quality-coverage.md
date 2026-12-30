# Quality and Coverage Implementation Plan

Part 1 is the plan (coverage for three languages, test checks, mutation check, final proof). Part 2 is the test specification.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development, with `- [ ]` steps. Read `2026-12-30-00-program.md` first, above all "Coverage and test quality" and "Review of every task"; it wins on any disagreement.

**Goal:** Measure 100% line, branch and function coverage for every source file in TypeScript, Python and Blood, and show that the tests notice mistakes.

**Architecture:** Each language's own tool writes its raw result; `tools/cov_gate.py` turns them into one table per file, compares that table with the list of tracked source files, and exits 1 on any gap. Blood has no coverage tool, so `tools/bcov` builds a program out of the tests, records which blocks of the generated code ran, and reads their source lines from the same build. `tools/mutate.py` then changes the code in small ways and expects a test to fail.

**Tech Stack:** Python 3.13 standard library for our tools; `@vitest/coverage-v8` 5.1.2 (same version as Vitest), `coverage` 7.18.1 and `pytest-cov` 7.1.0 (looked up 2026-12-30, pinned by plan 01); Deno's own coverage; Blood 0.0.27 and the `clang` it already needs.

**Spec:** Evint's request of 2026-12-30: "add review and ensure test is good", "target is 100% test coverage". Program decisions D28 to D30, FR-6, FR-7, H8.

**Status:** 📋 PLANNED. The Blood method was tried by hand on 2026-12-30 (see "What was tried"); the tools do not exist yet.

## What the operator does

1. After plan 01: runs part A (target: one day of agent work). From then on every plan is measured.
2. Any time: `python3 tools/ci.py coverage --plan NN`. It prints one line per gap, for example `packages/quantum-engine/src/scf.blood:212 branch not taken`, and a total per language.
3. After plans 07, 08 and 09 part A: runs part B, which measures the merged product and runs the mutation check (target: one night, on one laptop).
4. Reads `release/evidence/10/summary.md`: coverage per plan, surviving changes with their reasons, and review records.

## Logging and debugging

These are developer tools; the product gets no new event and no coverage code. Output is plain text on stdout, one gap per line, and JSON under `release/evidence/NN/coverage/`. `--verbose` prints each command and where its raw data went. When a Blood block cannot be mapped to a source line the tool prints the function and block and exits 1; it never drops it. Size: raw data stays in `.dev/coverage/` (ignored by git) and is replaced on each run.

## Scope

In: `tools/{cov_gate,mutate,check_tests}.py`, `tools/bcov/**`, `tests/quality/**`, `specs/coverage/{01,10}.yaml`, `release/evidence/10/`. Part A may also add missing tests to plan 01's packages, because plan 01 is finished by then. Part B may add tests and small fixes anywhere except plan 09 part B's files.
Out: the product's behaviour; coverage of Dockerfiles, YAML, HTML, CSS and SQL text. SQL is covered by the constraint inventory (FR-1007) and the tests of plan 04; the other files by the tests that start the shipped stack.

**What counts as a source file:** tracked `.ts`, `.tsx`, `.py` and `.blood` files under `apps/`, `packages/`, `tools/`, `reference/`, `images/` and `tests/`, with these exceptions, which are tests or only start them: test files (`*.test.ts(x)`, `*.spec.ts`, `*_test.ts`, `test_*.py`, `*_tests.blood`), stories, `*.config.ts`, `.d.ts`; under `tests/`, only `tests/backend/run.py`, `tests/integration/**/*.py`, `tests/integration/helpers` and `tests/e2e/**/*.py` count, because they judge results; `tests/quality/{canary,blood-forms}` never counts and is never collected as tests. A folder named `testdata/` never counts either: it holds what tests read or type-check, for example the type equalities of `packages/contracts/src/testdata`, so it is part of the tests. A folder under `tests/` or `reference/` that has a `ci.steps.json` step of stage `coverage` is run by that step only, not by the general `pytest --cov` run. A file without any executable statement (types only) is complete.

## What was tried (2026-12-30, Blood 0.0.27, macOS arm64)

The prototype and its sample are in `docs/spikes/2026-12-30-blood-coverage/`.

| Question | Answer |
|---|---|
| Can `blood test` itself be measured? | Blocks yes, lines no: test builds carry no line numbers in any mode, and code that only tests call is missing from every other build. Given up |
| What works? | Turn each `test "..." { }` into a function in a copy of the tree, add a `main` that calls them, let `blood --json check` name the missing `needs` and `fails` entries and add them (2 rounds for the sample), then build once with `--dev --symbols` through our `clang` wrapper |
| Which functions are seen? | All that ran or could run: private, generic, failing, service-using ones, and the converted tests |
| Is a gap reported exactly? | Yes: for `if`, `match`, `&&`, `for`, `?`, `fail` and generics the missed blocks were the branches the tests skip, with line and column from the same build |
| Traps found | Files named `*_tests.blood` are left out of programs, so copies are renamed. The final link does not use the wrapper, so the recorder sits in each `.ll`. The output path is fixed when compiling and compiled pieces are reused, so it must not change within one `--db` folder |
| Also works (second reviewer's sample) | `TempDir`, `provide`, a test-only dependency, `verify.property` with the layer in Task 1, helpers in several test files |
| Not tried | Linux; packages as large as ours; seeded tests, output capture and `expect_trap` in a converted program; whether cleanup blocks are always reached when all source branches are |

## Stack and versions

| Part | Version | Note |
|---|---|---|
| Vitest coverage | `@vitest/coverage-v8` 5.1.2 | must equal the Vitest version |
| Python coverage | `coverage` 7.18.1, `pytest-cov` 7.1.0 | branch mode, subprocesses |
| Deno | program table | `deno test --coverage`, `deno coverage --lcov` |
| Blood | 0.0.27 | `tools/bcov`, no extra package |

No mutation package is added: Stryker covers Vitest only, and we need Blood, Deno and Python as well.

## Gaps this plan closes

- No plan measured coverage; the word appeared only for component stories.
- Blood has no coverage tool.
- Nothing showed that a passing test would fail on a mistake, apart from a few named mutants.
- Nothing forced a review record per task.

## Alternatives considered

| Alternative | Why not |
|---|---|
| `kcov` or debugger breakpoints for Blood | Lines only, no branches; needs an extra tool per platform |
| `--pgo generate` counters | Counts without source lines, and only a subset of branches |
| Rewriting Blood sources to add counters | Would need our own Blood parser, and changes what is compiled |
| Line coverage only for Blood | Misses the untaken side of an `if`, which is where numerical code goes wrong |
| Stryker for TypeScript plus others per language | Three tools, three reports, still nothing for Blood |
| Coverage only at the end | Retrofitting tests to finished code finds fewer bugs and blocks the release |

## Risks

| Risk | Handling |
|---|---|
| Blood changes its generated code | Pinned version; `tools/bcov` fails on a block it cannot map; the canary project runs first |
| Measuring changes numerical results | Coverage builds are used for coverage only; gates and release use normal builds; one test compares the outputs of both |
| Recorder too slow in inner loops | One atomic flag per block, written once; T_COV_SLOW |
| 100% reached with empty tests | Test checks, the reviewer's three changes per task, and the mutation check |
| Exclusion list grows quietly | Four kinds only (program rule 4), each row needs proof, checked kinds run their command, unused rows fail, and the count is printed in every summary |
| Mutation run takes days | Nearest tests first, stop at the first failure; time limit per change; seeded sample outside critical files |

## Risks pinned by tests

| Risk | Test |
|---|---|
| Gap in a language goes unseen | F1 to F3, `test_each_language_gap_is_reported` |
| File without any test is forgotten | F4, `test_untested_file_is_zero_percent` |
| Stale recorder path | `test_two_runs_give_equal_results`, `test_db_path_is_bound_to_output` |
| Coverage build differs | `test_cov_build_same_manifest` |
| Tool reports success on no data | F6, `test_empty_report_is_error` |

## Requirements

- **FR-1001** `tools/cov_gate.py` MUST report lines, branches and functions per source file and exit 1 when any is missed, a source file has no data, or an expected raw report is missing or empty.
- **FR-1002** It MUST read Vitest and Deno lcov, `coverage.py` JSON and `bcov` JSON, and join results of the same file by taking what any run reached.
- **FR-1003** `--plan NN` MUST measure exactly the files the ownership table names for plan NN itself, using that plan's own tests. The extra write permission of plans 06 and 10 does not count: a fix there is covered by a test in the owning plan's package and measured with that plan. Plan 01's scaffold files count for the plan that filled them.
- **FR-1004** `tools/bcov` MUST record every source block in functions of our packages, including generic functions and functions never compiled, on macOS arm64 and Linux arm64.
- **FR-1005** Inline exclusion markers MUST fail. Only rows of `specs/coverage/NN.yaml` exclude lines, as program rule 4 says.
- **FR-1006** `tools/check_tests.py` MUST refuse skipped, focused and empty tests, tests without an assertion, snapshots, mocks, and finished tasks without a passing review record.
- **FR-1007** Every named constraint and trigger in schema `app` MUST be violated by at least one test (plan 04 writes the cases; `cov_gate.py` reads its inventory result).
- **FR-1008** `tools/mutate.py` MUST make one change at a time in a scratch copy, never in the working tree, and report killed, survived, invalid or timeout for each.
- **FR-1009** Part B MUST end with no missed line, branch or function in the merged product, and the mutation targets of program rule 8 met.
- **NFR-1001** `ci.py coverage --plan NN` MUST finish within T_COV_WALL on the reference laptop.

## Acceptance: hypotheses and proofs

| ID | Hypothesis | Experiment and deciding observable | Falsified if |
|---|---|---|---|
| H1 | A gap in any language is found | Canary project per language with one known missed line, branch and function each; the printed gaps | any gap missing, or an extra one |
| H2 | `bcov` tells the truth | 40 small Blood functions covering every control form, each run with a chosen input; the expected set of reached lines is written by hand | one difference |
| H3 | Results repeat | Two runs on the same commit, one from a clean `--db`, one reused | reports differ |
| H4 | Measuring does not change the science | `blood-probe` worker, normal and coverage build, same config; manifest digests | a digest differs |
| H5 | Plan 01 is at 100% | `ci.py coverage --plan 01` | exit code not 0 |
| H6 | The merged product is at 100% | `ci.py coverage` on `main` after wave 3 | exit code not 0 |
| H7 | The tests notice mistakes | `mutate.py` on the merged product | a survivor in a critical file without a recorded reason; under 90% killed elsewhere |

Named thresholds: T_COV_WALL 15 minutes per plan (two hours for the merged product), T_COV_SLOW coverage build at most 5 times slower than the normal test build, T_MUT_ONE 60 s per change. If a first real run shows that one of them cannot hold, it is set once from that run in an ADR.

### Fault-injection matrix

| ID | One change | Expected |
|---|---|---|
| F1 | Add an unused exported function to a TypeScript file | exit 1, file and line, "function not called" |
| F2 | Remove the test of one `else` in a Python tool | exit 1, "branch not taken" |
| F3 | Remove the zero case from a Blood test | exit 1, the line of `return 0` |
| F4 | Add a source file no test loads | exit 1, 0% |
| F5 | Add `/* v8 ignore next */` | exit 1, marker named |
| F6 | Delete the raw report of one language | exit 1, "no data", not 100% |
| F7 | Add an exclusion row that matches nothing | exit 1, "unused exclusion" |
| F8 | Remove every assertion from one test | `check_tests.py` exits 1 |
| F9 | Remove one task's review record | `check_tests.py` exits 1 |
| F10 | Give `mutate.py` a test command that always passes | every change survives, exit 1 |

## Execution contract: one shot, nothing left open

Program contract applies. Part A is done when H1 to H5 hold. Part B is done when H6 and H7 hold with evidence in `release/evidence/10/`. If a block cannot be mapped, or a cleanup block cannot be told from a source branch, stop and report with the smallest Blood example; never lower the target. A line that cannot be reached is a finding about the code: change the code.

## Preflight gate

| Needed | For | Check |
|---|---|---|
| Plan 01 merged | A | `git log main` holds its merge; `tools/ci.py all` green |
| Pins for `@vitest/coverage-v8`, `coverage`, `pytest-cov` | A | in the lockfiles |
| Blood 0.0.27 and `clang` | A | `blood --version`, `clang --version` |
| 5 GB free disk | A, B | `check_preflight.py` |
| Plans 02 to 08 and 09 part A merged, each with exit 0 from its own coverage stage | B | `python3 tools/ci.py coverage --plan NN` rerun for each |
| One night on one laptop | B | Evint |
| Free memory: swap in use below 8 GB | A, B | `sysctl vm.swapusage`; timings on a swapping laptop mean nothing |

## Global Constraints

- Tools use only the Python standard library, run on macOS and Linux, and never write into the source tree.
- All builds and test runs go through `tools/heavy.py`.
- Coverage runs leave out tests marked `timing` (time limits mean nothing on a measured build) and `science` (long runs that prove physics, not lines). A line reached only by such a test counts as missed and gets a short test of its own. Both kinds still run in the normal `ci.py` stages.
- Each tool is held to its own rules: `tools/{cov_gate,mutate,check_tests}.py` and `tools/bcov` are at 100% too.
- Program rule "Review of every task" applies to every task here.

## Review Focus

1. A path on which the tool prints 100% without having measured: missing data, wrong path prefix, empty file list.
2. Blood blocks put in the `compiler` list that are really source branches.
3. Joining results of the same file measured under two paths (container and host).
4. A change counted as killed because the build broke, not because a test failed.

## Decisions (all settled)

| # | Decision | Reason |
|---|---|---|
| K0 | Reports go to `.dev/coverage/`; `--evidence DIR` copies the summary to `release/evidence/<NN or 10/b>/coverage/` | Measuring must not make the tree dirty |
| K1 | A Blood branch is a block reached by a conditional jump that has a source line. Blocks that only trap on compiler checks, only clean up moved values, or have no source line are listed as `compiler` and are not counted | They are not decisions in our source |
| K2 | K1's sorting is proven on H2's 40 functions, and the number of `compiler` blocks per file is printed | A wrong rule would hide gaps |
| K3 | A Blood function that the build does not contain counts as missed; the list comes from `blood --json map FILE` | Nothing calls it, so Blood never compiles it |
| K8 | A converted test must pass, one process per test; a failing one stops the run | A failure would mean the copy behaves differently from the test |
| K4 | Results of all copies of a generic function are joined | One tested type is enough for a line; types are a matter for tests, not coverage |
| K5 | The recorder path is `.dev/coverage/bcov/hits`, with its own `--db` folder next to it | A changed path would leave old pieces writing elsewhere |
| K6 | `mutate.py` works on text, with a short list of operators, and lets the compiler reject bad changes | Works for all three languages without parsers |
| K7 | Outside critical files `mutate.py` takes a seeded sample of 200 changes per package | Bounded time; the seed is in the report |

## File Structure

```text
tools/cov_gate.py  tools/mutate.py  tools/check_tests.py       tools/tests/test_<each>.py
tools/bcov/{clang,convert.py,instrument.py,report.py}          tools/bcov/tests/test_{convert,instrument,report}.py
tests/quality/canary/{ts,deno,py,blood}/                       small projects with known gaps
tests/quality/blood-forms/{forms.blood,forms_tests.blood,expected.json}
specs/coverage/{01,10}.yaml     release/evidence/10/{a,b}/     architecture/adr/10-*.md
```

`tools/bcov/clang` is a three-line Python program that calls `instrument.main()`; its name must be `clang` because Blood checks it. It has no `.py` ending, so `cov_gate.py` names it as an extra source file.

## Parallel groups

| Group | Tasks | Files owned | Waits for |
|---|---|---|---|
| A1 | 1 | `tools/bcov/**`, `tests/quality/{canary/blood,blood-forms}` | plan 01 |
| A2 | 2 | `tools/cov_gate.py`, `tests/quality/canary/{ts,deno,py}` | plan 01 (reads `bcov` JSON in the format below) |
| A3 | 3 | `tools/check_tests.py` | plan 01 |
| A4 | 4 | `tools/mutate.py` | plan 01 |
| A5 | 5 | missing tests in plan 01's packages, `specs/coverage/01.yaml` | 1, 2, 3, 4 |
| B1 | 6 | tests anywhere (one agent per plan's packages) | wave 3 |
| B2 | 7 | tests anywhere, `specs/coverage/*.yaml` reasons | 6 |

## Tasks

Shorthand: "Run; FAIL. Implement. PASS." means run the named tests, see the named failure, write the code, run again.

### Task 1: Blood coverage (`tools/bcov`)

**Files:** Create `tools/bcov/{clang,convert.py,instrument.py,report.py}`, tests, `tests/quality/blood-forms/*`, `tests/quality/canary/blood/*`. Start from the prototype in `docs/spikes/2026-12-30-blood-coverage/`.
**Interfaces:**
- `convert.py`: `convert(source: str) -> tuple[str, list[Converted]]` turns each test block into `pub fn cov_test_N` and drops its attributes after noting the tags (Blood allows them on tests only); `Converted = {fn, name, tags, seeded}`. Tests tagged `timing` or `science` are left out. A seeded test runs with seeds 0 to 7. A test with a `std.Tape` parameter is an error that names it (our tests use `verify.property` instead). `solve(tree) -> int` repeats `blood --json --all-errors check` and adds the `needs` and `fails` entries it names, at most 10 rounds; a round that adds nothing stops with the first diagnostic. The copy of `package.blood` moves test dependencies and test grants into the normal ones. The copied tree is `.dev/coverage/tree`. The generated `main` has its own namespace and file, `bcov_main`, so an app keeps its own `main`; it runs the test whose number it gets, inside `provide { bcov_main.FailFast } { ... }`, where `pub layer FailFast: std.test.Asserts { fn check(site: u64, ok: bool) { assert ok } }`, because `verify.property` needs that service and programs have no default for it.
- `instrument(ll: str, prefixes: list[str], hits_path: str) -> str`: adds a call to a private recorder at the start of each `bb_N` of functions whose name holds one of our package prefixes. The recorder sets an atomic flag and on the first hit appends `<function>:<block>` to `hits_path` with one `write`, so nothing is lost when a process traps or is killed.
- `clang`: passes every call to the real compiler unchanged, except that `.ll` inputs of a `-c` call are replaced by instrumented copies.
- `blocks(ll: str) -> list[Block]`, `Block = {site, file, line, column, kind: "source"|"compiler", from: [site]}`, read from the same `.ll` files.
- `report.py --packages DIR... --out FILE` builds the converted tests and, for apps, the program itself with `--dev --symbols`, runs the tests, joins both, and writes `{"schema":"bcov/1","files":[{"path","lines":{"<n>":bool},"branches":[{"line","column","taken":bool}],"functions":[{"name","line","called":bool}],"compiler_blocks":int}]}`. Lines refer to the original files (conversion keeps the line count).
- [ ] Write `forms.blood`: 40 small functions with `if`, `if/else`, nested `if`, `match` with and without a default, `&&`, `||`, `for`, `while`, early `return`, `?`, `fail`, generic, closure, moved values, overflow-checked arithmetic, slice access, `provide`, a tagged test and a `verify.property` test; and `expected.json`, written by hand from the source.
- [ ] Tests: `test_forms_match_expected` (H2), `test_missing_zero_case_is_reported` (F3), `test_never_called_function_is_missed`, `test_private_and_test_only_functions_are_mapped`, `test_generic_copies_are_joined`, `test_convert_keeps_line_numbers`, `test_solve_adds_needs_and_fails` (literal diagnostics in, literal signature out, and once with the real compiler), `test_solve_without_progress_stops`, `test_tape_test_is_refused`, `test_failing_converted_test_stops`, `test_two_runs_give_equal_results` (H3), `test_db_path_is_bound_to_output`, `test_block_without_file_exits_1`, `test_trapped_and_killed_process_keeps_hits` (`blood-probe` exit 101 and `SIGKILL`), `test_program_started_by_python_is_measured`, `test_normal_binary_untouched` (coverage programs live only in `.dev/coverage/tree`), `test_cov_build_same_manifest` (H4), `test_overhead_below_limit` (T_COV_SLOW).
- [ ] Run; FAIL. Implement. PASS on macOS arm64, then in plan 01's Linux image.
- [ ] Write ADR `10-blood-coverage.md`: Q1 are cleanup blocks always reached when all source branches are; Q2 do seeds, output capture, `expect_trap` and `blas` work in a converted program (a form that does not is measured by a test written differently, never left out); Q3 does it hold on Linux.
- [ ] Commit `feat(tools): measure Blood line and branch coverage`.

**Acceptance:** H2, H3, H4, F3.

### Task 2: One report and one gate (`tools/cov_gate.py`)

**Files:** Create `tools/cov_gate.py`, test, `tests/quality/canary/{ts,deno,py}/*`, `specs/coverage/10.yaml`.
**Interfaces:** `python3 tools/cov_gate.py [--plan NN] [--evidence DIR] [--from-raw DIR] [--verbose]`; exit 0 at 100%, 1 on a gap or missing data, 2 on bad arguments. First runs `tools/build.py` for the engines that exist, because Python and Deno tests start them. Then runs, through `heavy.py`: Vitest with the lcov reporter through the root `vitest.config.ts` (contracts, domain-core) and `tests/web/vitest.config.ts` (all web projects), limited to the selected files; plan 04's `run.py test --coverage DIR` when present; `deno test --coverage` for other Deno tests, except `apps/{api,scheduler}` and `packages/server-kit`, which only `run.py` runs, and `images` and `apps/blood-probe/host`, which have their own `coverage` steps; `pytest --cov --cov-branch` with subprocess measurement over `tools/tests`, `tools/bcov/tests` and every directory under `tests/` that holds `test_*.py` except `tests/release/unit` (own step, needs its image) and `tests/quality`, with `--cov-fail-under=0`, because only the joined result is judged; `bcov`. A plan adds its own measured runs as `ci.steps.json` steps with stage `coverage` (`stack: true` when they need the running app); each step writes `lcov.info`, `coverage.json` (from `coverage json`) or `bcov.json` to `$BSTUDIO_COVERAGE_DIR/<step name>/`, and a step that writes none is an error. Path mapping for data made in containers: `/app/` and `/repo/` become the repository root. Pure parts: `parse_lcov(text)`, `parse_coveragepy(obj)`, `parse_bcov(obj)`, `join(reports)`, `gaps(joined, source_files, exclusions) -> list[Gap]`. Writes `.dev/coverage/<NN or all>/summary.json`: `{commit, dirty, files, lines:{total,hit}, branches:{...}, functions:{...}, exclusions, compiler_blocks}`.
- [ ] Tests: `test_each_language_gap_is_reported` (H1: the exact list of printed gaps per canary), `test_untested_file_is_zero_percent` (F4), `test_marker_fails` (F5, one per marker), `test_empty_report_is_error` and `test_missing_report_is_error` (F6), `test_unused_exclusion_fails` (F7), `test_exclusion_kind_must_be_known`, `test_generated_file_must_match_its_generator`, `test_container_and_host_paths_join` (literal `/app/tools/backup.py` and `tools/backup.py`), `test_plan_step_is_run_and_merged`, `test_plan_step_without_report_is_error`, `test_same_line_hit_in_one_of_two_reports_is_hit`, `test_plan_filter_uses_ownership`, `test_spawned_deno_process_is_measured` (a child stopped with `SIGTERM` that handles it; one killed with `SIGKILL` writes nothing, tried with Deno 2.9.0), `test_constraint_inventory_gap_fails` (FR-1007), `test_no_source_files_is_error`, `test_timing_and_science_tests_do_not_count`.
- [ ] Run; FAIL. Implement. PASS. Commit `feat(tools): gate on full coverage in every language`.

**Acceptance:** H1, F1, F2, F4 to F7.

### Task 3: Test and review checks (`tools/check_tests.py`)

**Files:** Create `tools/check_tests.py`, test.
**Interfaces:** `python3 tools/check_tests.py [--plan NN]`. Refuses: `skip`, `only`, `todo`, `fixme`, `xfail`, `@skip` in any test (an environment condition is allowed only as a Playwright `grepInvert` tag); a test body without an assertion; `toMatchSnapshot`, `toMatchInlineSnapshot`, `toHaveScreenshot` as the only check; `vi.mock`, `vi.fn`, `jest.`, `unittest.mock`, `monkeypatch.setattr` on our own modules, Blood's `MemFs`, and Playwright `page.route` on anything under `/api` or `/health` (serving a test's own bundle from another path is allowed). A plan's finished tasks are its checked boxes; each needs `release/evidence/NN/tasks/T<k>/{red.log,green.log,review.json}` as the program plan describes, where `review.json.commit` is an ancestor of `HEAD`, `red.log` shows a failed run and at least three changes were killed. A task that only writes evidence or documents, or is done by a person, needs only `review.json` with the plan verdict; one that changes tests, SQL, images or compose files needs the logs and both verdicts, but no killed changes.
- [ ] Tests: one refused and one accepted example per rule and language; `test_missing_review_fails` (F9), `test_review_with_two_mutants_fails`, `test_review_without_code_change_needs_none`, `test_red_log_that_passed_fails`, `test_assertion_in_helper_counts` (a helper named `expect*` or `assert*` in the same package), `test_no_tests_found_is_error`.
- [ ] Run; FAIL. Implement. PASS. Commit `feat(tools): refuse weak tests and unreviewed tasks`.

**Acceptance:** F8, F9.

### Task 4: Mutation check (`tools/mutate.py`)

**Files:** Create `tools/mutate.py`, test.
**Interfaces:** `python3 tools/mutate.py [--critical GLOB...] [--paths GLOB...] [--sample N --seed S] --out FILE`. `--critical` files need every change killed or recorded as equivalent; `--paths` files need 90%. Equivalent changes are listed in `specs/coverage/NN.yaml` under `equivalent: [{path, line, old, new, reason, refuted_by}]`, separate from the exclusions; an entry that matches no survivor fails. Pure: `candidates(source: str, language: str) -> list[Change]`, `Change = {line, column, old, new, operator}`. Operators: `<` to `<=` and back, `>` to `>=` and back, `==` to `!=`, `+` to `-`, `*` to `/`, `&&` to `||` (Python `and` to `or`), `true` to `false`, a number `n` to `n+1` (floats times 1.01), `if c` to `if !c`, a returned value to its zero, one statement removed. Strings, comments, imports and log lines are left alone. For each change it copies the tree with `git worktree` into `.claude/worktrees/mutate-<pid>` once, installs the locked dependencies there, and first runs the chosen tests on the unchanged code: if they fail, it stops with "tests fail without a change", so a missing database never counts as a kill. Then it applies the change, runs the tests nearest to the file and stops at the first failure: `blood test FILE` (Blood picks the tests that reach it), `vitest related FILE`, the mirrored `test_*.py`, or for plan 04's Deno code the mirrored `*_test.ts` through `run.py test`; if all pass, the rest of the owning package's tests run before the change is called a survivor. Then it restores the file. Result per change: `killed` (a test failed, named), `survived`, `invalid` (did not compile or type-check), `timeout` (counts as killed, after T_MUT_ONE and one repeat). The report names the commit it ran on. Exit 1 when the targets of program rule 8 are missed. The worktree is removed at the end, also after an error.
- [ ] Tests: `test_candidates_per_operator` (literal lists for one snippet per language), `test_string_and_comment_untouched`, `test_survivor_is_reported`, `test_broken_build_is_invalid_not_killed`, `test_failing_baseline_stops`, `test_always_passing_tests_exit_1` (F10), `test_working_tree_is_never_changed` (`git status` equal before and after, also after `SIGINT`), `test_same_seed_same_sample`, `test_equivalent_needs_reason`.
- [ ] Run; FAIL. Implement. PASS. Commit `feat(tools): add mutation check for all languages`.

**Acceptance:** F10.

### Task 5: Plan 01 to 100%

**Files:** Tests in plan 01's packages and tools; `specs/coverage/01.yaml`; `release/evidence/{01,10/a}/`.
- [ ] Run `python3 tools/ci.py coverage --plan 01` and `--plan 10`; save the first list of gaps as evidence.
- [ ] Close each gap with a test that would fail on a plausible bug; remove code nobody can reach. One commit per package: `test(<package>): cover <what>`.
- [ ] Run `mutate.py` on plan 01's critical files: `packages/blood-core/src`, `packages/domain-core/src/base`, `tools/heavy.py`, `tools/check_ownership.py`. Kill or explain each survivor.
- [ ] Both coverage runs exit 0; time them against T_COV_WALL. Commit `test: bring the foundation to full coverage`.

**Acceptance:** H5; program F10, F11.

### Task 6: Merged product to 100% (part B)

- [ ] On `main` after wave 3: `python3 tools/ci.py coverage` with no plan, and at the end `cov_gate.py --evidence release/evidence/10/b`. Files measured by several plans are joined; save the list of gaps.
- [ ] Give each package's gaps to one agent (at most four at once, each in its own worktree). Fix by a test in the owning package; a defect found on the way is fixed with its failing test first and listed in `release/evidence/10/b/fixes.json`.
- [ ] Repeat until exit 0. Commit per package `test(<package>): cover <what>`.

**Acceptance:** H6.

### Task 7: Do the tests notice mistakes (part B)

- [ ] Check that the critical list of each plan contains at least: force, energy, integrator, Monte Carlo and statistics code (02); integrals, SCF, DIIS and grid (03); `reduceAttempt`, validity, verify, commit, purge, guard, recipe rules and estimates (04); event reconciler, draft reducer, artifact reader and labels (05); edition models (07, 08); backup and restore (09).
- [ ] `python3 tools/heavy.py -- python3 tools/mutate.py --critical <critical>` in full, then the seeded sample for the rest, split by package so that a stopped run continues with the next package.
- [ ] For each survivor in a critical file: write the test that kills it, or record it as equivalent with a reason that a second agent has tried to refute.
- [ ] Write `release/evidence/10/summary.md` and `specs/requirements/10.yaml`; run `ci.py all`. Final branch review. Commit `test: prove the tests notice mistakes`.

**Acceptance:** H7; program H8, FR-6, FR-7.

## Hand-offs

- **Plan 01:** the `coverage` stage and `check_tests.py` in `guard`, both `absent` until the tools exist; the three pins; ownership rows for plan 10.
- **Plan 04:** `run.py test --coverage DIR` writes lcov with repository-relative paths, including spawned processes; the constraint inventory writes `constraints.json` there: `[{"name","table","violated_by":[test]}]`.
- **Plans 02 to 09:** each has a "Coverage and hard-to-reach code" section with its critical files.
- **Plan 09 part B:** starts after part B here and collects `release/evidence/10/`.

# Part 2: test specification

### `tools/bcov/tests/test_instrument.py`
Input is a short `.ll` text kept in the test with two functions, one of ours and one of `std`. Expected: recorder calls only in ours, one per `bb_N`, none in `entry_alloca`; text otherwise unchanged; libc declarations not repeated when already present.

### `tools/bcov/tests/test_report.py`
`expected.json` is `{function: {"input": str, "lines": [int], "missed_branches": [[line, column]]}}` and is written from reading `forms.blood`, never from tool output. The test asserts that it holds 40 functions before comparing.

### `tools/tests/test_cov_gate.py`
Helper `run_canary(name: str) -> tuple[int, list[str]]` runs the real tools on a temporary copy. The expected gaps are literal strings, for example `src/calc.ts:7 branch not taken`. Joining and gap logic is also tested on literal objects without any tool.

### `tools/tests/test_check_tests.py`
Table of `(language, source, expected_rule_or_none)`; each refused row has an accepted twin that differs only in the refused part.

### `tools/tests/test_mutate.py`
A temporary git repository with one Python module and two tests, one strong and one weak. Expected: exact list of changes, exact killed and survived sets, and an unchanged working tree.
