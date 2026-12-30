# 10: Blood coverage

2026-12-30. Blood 0.0.27, macOS arm64. Tool: `tools/bcov`.

## Method

Test blocks become functions of a generated program, which is built with `--dev --symbols` through
`tools/bcov/clang`. That wrapper records each `bb_N` of our functions; lines and columns come from
the same LLVM text.

Findings that shape the tool:

- A conditional jump targets an empty block with no source position. The branch is recorded on that
  block and placed at the code behind it, or at the decision when the arm has no code (`if` without
  `else`, a lone `continue`).
- `a < b` on a generic `T: Ord` lowers to several jumps at one position, some never reachable for a
  given type. Jumps on a `std.Ord` result whose targets all sit at the jump's position are not branches.
- Generated checks (overflow, bounds, growth, drop flags) live in blocks that are not `bb_N`, or in
  blocks that only trap; neither is counted.
- Blood keeps a finished program in its `--db` store and then does not call `clang` again, so the
  store is deleted before every coverage build.
- The converted program reads its arguments, so its manifest gets `.Env`; `package.lock` entries lose
  `test_only` when test dependencies become normal ones.
- `&&` and `||` count each operand's two outcomes separately from the arms of the `if`.

## What is not measured as source

`testdata/` folders count as test code (approved 2026-12-30): they hold what tests read or type-check. This is a rule of
`tools/cov_gate.py`, not a row of `specs/coverage`, so it is written here and in plan 10.

## Q1: are cleanup blocks reached when all source branches are?

Yes, in everything tried. A package with moved values across `?`, in one arm of `if` and `match`,
`continue` and `break` in a loop that owns a vector, `defer` and `errdefer`, gave 64 blocks, all
reached once every source branch was (2 of them `compiler`). On the 40 forms the only unreached
`compiler` blocks are the trap defaults of exhaustive `match`. They are not counted either way.

## Q2: seeds, output capture, `expect_trap`, `blas`

All four work in a converted program.

- Seeds: a `(seed: u64)` test runs once per seed 0 to 7, one process each.
- Output capture: `std.sys.Stdio.Capture` with `CaptureControl.stdout_text()?`.
- `expect_trap`: needs `provide { std.test.TrapChild }` and an `ffi` entry in `package.blood` for
  `fork`, `waitpid`, `pipe`, `dup2`, `alarm`. `blood test` itself demands the same. Hits of the forked
  child are recorded.
- `blas`: `provide { blas.Ref }` works.

## Q3: Linux

Not run yet. The recorder uses the Linux `open` flags (1089) there; this must be tried in plan 01's
image before part A is called done.
