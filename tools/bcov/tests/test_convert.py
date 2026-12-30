import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import convert  # noqa: E402

SOURCE = '''namespace demo.calc

test "one { brace" {
    assert half(8)? == 4
}

@tag("slow")
test "seeded" (seed: u64) {
    assert seed < 8
}

@tag("timing")
test "left out" {
    assert slow()
}

fn helper() -> i64 { 1 }
'''


def test_convert_keeps_line_numbers():
    out, tests = convert.convert(SOURCE, 3)
    assert out.count("\n") == SOURCE.count("\n")
    lines = out.split("\n")
    assert lines[2] == "pub fn cov_test_3() {"
    assert lines[7] == "pub fn cov_test_4(seed: u64) {"
    assert lines[6] == "" and "slow()" not in out and '"left out"' not in out
    assert lines[16] == "fn helper() -> i64 { 1 }"
    assert [(t.qualified, t.name, t.tags, t.seeded) for t in tests] == [
        ("demo.calc.cov_test_3", "one { brace", [], False),
        ("demo.calc.cov_test_4", "seeded", ["slow"], True)]


def test_host_is_left_to_the_program_root():
    out, _ = convert.convert('test "a" {\n    provide { std.sys.Host } {\n        run()\n    }\n}\n')
    assert out == "pub fn cov_test_0() {\n    {\n        run()\n    }\n}\n"


def test_a_test_that_calls_main_runs_in_the_root():
    out, [test] = convert.convert('namespace app.cli\ntest "a" {\n    assert main() == 2\n}\n')
    assert out == "namespace app.cli\n\n\n\n"
    assert test.inline == "    assert app.cli.main() == 2"
    assert test.inline in convert.main_source([test], {})


def test_tape_test_is_refused():
    with pytest.raises(convert.ConvertError, match="draws"):
        convert.convert('test "draws" (seed: u64, mut t: std.Tape) {\n}\n')


def test_solve_reads_literal_diagnostics_and_writes_signature():
    needs = ("[check] rejected service_wiring: write `needs { std.sys.Env }` on it "
             "(demo.calc.cov_test_0) at src/x.blood:1:1")
    fails = ("[check] rejected unhandled_failure: add `demo.Bad` to this function's `fails { ... }` "
             "clause (demo.calc.cov_test_0) at src/x.blood:2:1")
    assert convert.read_diagnostic(needs) == ("demo.calc.cov_test_0", {"std.sys.Env"}, set())
    assert convert.read_diagnostic(fails) == ("demo.calc.cov_test_0", set(), {"demo.Bad"})
    assert convert.read_diagnostic("[check] rejected type_mismatch (demo.f) at x") is None
    _, tests = convert.convert('namespace demo.calc\ntest "a" {\n}\n')
    effects = {"demo.calc.cov_test_0": ({"std.sys.Env"}, {"demo.Bad"})}
    signature = "pub fn cov_test_0() needs { std.sys.Env } fails { demo.Bad } {"
    once = convert.add_effects("pub fn cov_test_0() {\n}\n", tests, effects)
    assert once.split("\n")[0] == signature
    assert convert.add_effects(once, tests, effects) == once
    assert "demo.calc.cov_test_0()?" in convert.main_source(tests, effects)


def _tree_with(tmp_path: Path, body: str) -> "convert.Tree":
    (tmp_path / "src").mkdir()
    (tmp_path / "package.blood").write_text(
        'Package {\n    name: "demo"\n    caps: [.Env, .Stdio]\n}\n')
    source, tests = convert.convert(f"namespace demo\n{body}")
    env = dict(os.environ, PATH=f"{Path.home()}/.blood/bin{os.pathsep}{os.environ['PATH']}")
    return convert.Tree(tmp_path, tmp_path, {tmp_path / "src" / "x_cov.blood": (source, tests)},
                        tmp_path / "db", env)


@pytest.mark.heavy
def test_solve_adds_needs_and_fails(tmp_path):
    tree = _tree_with(tmp_path, 'pub struct Bad { pub at: i64 }\n'
                                'pub fn half(x: i64) -> i64 fails { Bad } { x / 2 }\n'
                                'test "a" {\n    assert half(8)? == 4\n}\n')
    assert convert.solve(tree) >= 1
    text = (tmp_path / "src" / "x_cov.blood").read_text()
    assert "pub fn cov_test_0() fails { demo.Bad } {" in text


@pytest.mark.heavy
def test_solve_without_progress_stops(tmp_path):
    tree = _tree_with(tmp_path, 'test "a" {\n    assert missing() == 1\n}\n')
    with pytest.raises(convert.ConvertError, match="after 0 rounds"):
        convert.solve(tree)


def test_a_doc_comment_above_a_test_becomes_a_plain_comment():
    source = ('namespace a\n\n/// Kept: it documents `f`.\nfn f() {}\n\n/// About the test.\n'
              '/// Second line.\n@tag("heavy")\ntest "t" {\n    f()\n}\n')
    out, [only] = convert.convert(source)
    assert "/// Kept: it documents `f`." in out
    assert "// About the test.\n// Second line.\n\npub fn cov_test_0() {" in out
    assert "/// About" not in out and out.count("\n") == source.count("\n")



def test_the_declared_timeout_of_a_test_is_kept():
    source = 'namespace a\n\n@timeout(ms: 600000)\ntest "long" {\n    assert true\n}\n\ntest "short" {\n    assert true\n}\n'
    _, tests = convert.convert(source)
    assert [t.timeout_s for t in tests] == [600, 0]
