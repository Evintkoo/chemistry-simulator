import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import textwrap
import time
from pathlib import Path

import pytest

TOOL = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOL))
sys.path.insert(0, str(TOOL.parent))
import report  # noqa: E402

REPO = TOOL.parents[1]
QUALITY = REPO / "tests" / "quality"
BLOOD_PATH = f"{Path.home()}/.blood/bin{os.pathsep}{os.environ['PATH']}"
T_COV_SLOW = 5.0


@pytest.fixture(autouse=True, scope="session")
def blood_on_path():
    before = os.environ["PATH"]
    os.environ["PATH"] = BLOOD_PATH
    yield
    os.environ["PATH"] = before


def package(root: Path, manifest: str, files: dict[str, str]) -> Path:
    (root / "src").mkdir(parents=True)
    (root / "package.blood").write_text(manifest)
    for name, text in files.items():
        (root / "src" / name).write_text(text)
    if "source: .Blood" in manifest:
        subprocess.run(["blood", "pkg", "lock"], cwd=root, check=True, env=dict(os.environ, PATH=BLOOD_PATH))
    return root


def forms_package(root: Path) -> Path:
    manifest = ('Package {\n    name: "forms"\n    test_deps: [Dep { name: "verify", source: .Blood }]\n'
                '    caps: [.Fs, .Stdio]\n    test_caps: [.Env, .Fs, .Stdio, .Clock]\n}\n')
    files = {n: (QUALITY / "blood-forms" / n).read_text() for n in ("forms.blood", "forms_tests.blood")}
    return package(root, manifest, files)


@pytest.fixture(scope="session")
def forms(tmp_path_factory):
    root = forms_package(tmp_path_factory.mktemp("forms"))
    return root, report.measure([root])


def function_ranges(source: str) -> dict[str, range]:
    lines = source.split("\n")
    starts = [i for i, x in enumerate(lines, 1) if re.match(r"(pub )?fn ", x)]
    ends = starts[1:] + [len(lines) + 1]
    return {re.search(r"fn (\w+)", lines[s - 1]).group(1): range(s, e) for s, e in zip(starts, ends)}


@pytest.mark.heavy
def test_forms_match_expected(forms):
    expected = json.loads((QUALITY / "blood-forms" / "expected.json").read_text())
    assert len(expected) == 40
    ranges = function_ranges((QUALITY / "blood-forms" / "forms.blood").read_text())
    assert set(ranges) == set(expected)
    [file] = forms[1]["files"]
    for name, want in expected.items():
        span = ranges[name]
        lines = {int(n): hit for n, hit in file["lines"].items() if int(n) in span}
        assert {n for n in want["lines"] if not lines.get(n)} == set(), name
        assert sorted(n for n, hit in lines.items() if not hit) == want["missed_lines"], name
        missed = sorted([b["line"], b["column"]] for b in file["branches"]
                        if b["line"] in span and not b["taken"])
        assert missed == sorted(want["missed_branches"]), name


def functions(result: dict) -> dict[str, bool]:
    return {f["name"]: f["called"] for file in result["files"] for f in file["functions"]}


@pytest.mark.heavy
def test_never_called_function_is_missed(forms):
    assert functions(forms[1])["forms.never_called"] is False
    lines = forms[1]["files"][0]["lines"]
    assert [lines[n] for n in ("310", "311", "313")] == [False, False, False]


@pytest.mark.heavy
def test_private_and_test_only_functions_are_mapped(forms):
    called = functions(forms[1])
    assert called["forms.private_abs"] is True  # private
    assert called["forms.zigzag"] is True  # only a test calls it
    assert called["forms.eat"] is False


@pytest.mark.heavy
def test_generic_copies_are_joined(forms):
    names = [f["name"] for f in forms[1]["files"][0]["functions"]]
    assert names.count("forms.larger") == 1
    # The i64 copy takes one side and the str copy the other; joined, both are reached.
    lines = forms[1]["files"][0]["lines"]
    assert lines["196"] and lines["198"]


@pytest.mark.heavy
def test_two_runs_give_equal_results(forms):
    root, first = forms
    assert report.measure([root]) == first


def test_db_path_is_bound_to_output(tmp_path):
    one = package(tmp_path / "a", 'Package {\n    name: "a"\n}\n', {})
    run = report.Run(tmp_path / "a", [one], False)
    assert run.db.parent == run.hits.parent == tmp_path / "a" / ".dev" / "coverage" / "bcov"
    assert run.env["BCOV_HITS"] == str(run.hits)


def canary(tmp_path: Path) -> Path:
    shutil.copytree(QUALITY / "canary" / "blood", tmp_path / "canary")
    return tmp_path / "canary"


@pytest.mark.heavy
def test_missing_zero_case_is_reported(tmp_path):
    [file] = report.measure([canary(tmp_path)])["files"]
    assert file["path"] == "src/calc.blood"
    assert [n for n, hit in file["lines"].items() if not hit] == ["5", "11"]
    assert [(b["line"], b["taken"]) for b in file["branches"] if not b["taken"]] == [(5, False)]
    assert [f["name"] for f in file["functions"] if not f["called"]] == ["calc.unused"]


@pytest.mark.heavy
def test_failing_converted_test_stops(tmp_path, capsys):
    root = canary(tmp_path)
    tests = root / "src" / "calc_tests.blood"
    tests.write_text(tests.read_text().replace("sign(3) == 1", "sign(3) == 2"))
    out = tmp_path / "out.json"
    assert report.main(["--packages", str(root), "--out", str(out)]) == 1
    assert '"signs without zero" failed with exit 101' in capsys.readouterr().err
    assert not out.exists()
    # The copy is put back even after a failure.
    assert (root / ".dev" / "coverage" / "tree" / "src" / "calc_tests.blood").is_file()


APP = '''namespace app

fn boom(x: u64) -> u64 {
    x + std.u64.MAX
}

fn spin() needs { std.sys.Stdio } {
    try { std.sys.Stdio.write_out("up\\n")? } catch { std.sys.IoError { .. } => () }
    let n = 0u64
    while n < 1000 {
        n = (n + 1) % 1000
    }
}

pub fn main() -> u8 needs { std.sys.Env, std.sys.Stdio } {
    let a = std.os.args()
    if a[0] == "trap" {
        let _ = boom(1)
    }
    if a[0] == "spin" {
        spin()
    }
    0
}
'''
DRIVER = '''import subprocess, sys
from pathlib import Path
program = next(Path("dist/bin").glob("*/probe-app"))
assert subprocess.run([program, "trap"]).returncode == 101
child = subprocess.Popen([program, "spin"], stdout=subprocess.PIPE)
assert child.stdout.readline() == b"up\\n"
child.kill()
assert child.wait() == -9
'''


@pytest.fixture(scope="session")
def killed_app(tmp_path_factory):
    root = tmp_path_factory.mktemp("killed")
    (root / "workspace.blood").write_text(
        'Workspace {\n    members: ["apps/probe-app"]\n    toolchain: "0.0.27"\n}\n')
    app = package(root / "apps" / "probe-app",
                  'Package {\n    name: "probe-app"\n    entry: "app.main"\n    caps: [.Env, .Stdio]\n}\n',
                  {"app.blood": APP})
    (root / "drive.py").write_text(DRIVER)
    return root, report.measure([app], [f"{sys.executable} drive.py"])


@pytest.mark.heavy
def test_trapped_and_killed_process_keeps_hits(killed_app):
    called = functions(killed_app[1])
    assert called == {"app.boom": True, "app.spin": True, "app.main": True}


@pytest.mark.heavy
def test_program_started_by_python_is_measured(killed_app):
    [file] = killed_app[1]["files"]
    assert file["path"] == "apps/probe-app/src/app.blood"
    assert file["lines"]["9"] and file["lines"]["20"]


@pytest.mark.heavy
def test_normal_binary_untouched(killed_app):
    root = killed_app[0]
    assert not (root / "dist").exists()
    assert list((root / ".dev" / "coverage" / "tree").glob("dist/bin/*/probe-app"))


def build(cwd: Path, out: Path, env: dict, db: Path, entry: str) -> Path:
    subprocess.run(["blood", "--db", str(db), "build", "--dev", "--symbols", entry, "-o", str(out)],
                   cwd=cwd, env=env, check=True, capture_output=True)
    return out


@pytest.mark.heavy
def test_cov_build_same_manifest(tmp_path):
    import check_probe_worker as worker

    root = tmp_path / "ws"
    report.copy_sources(REPO, root)
    subprocess.run([sys.executable, "tools/build.py", "blood-probe", "--info-only", "--git", "test"],
                   cwd=root, check=True)
    app = root / "apps" / "blood-probe"
    run = report.Run(root, [app, root / "packages" / "blood-core"], False)
    (run.work / "ll").mkdir(parents=True)
    run.hits.touch()
    plain_env = dict(os.environ, PATH=BLOOD_PATH, BLOOD_JOBS="2")
    plain = build(app, tmp_path / "plain", plain_env, tmp_path / "plaindb", "probe.cli.main")
    run.build("probe.cli.main", tmp_path / "covered", app)

    digests = []
    for name, program in (("a", plain), ("b", tmp_path / "covered")):
        done, out = worker.run_worker(program, tmp_path / name, worker.config(worker.CASES["off_axis"]))
        assert done.returncode == 0
        manifest = json.loads((out / "manifest.json").read_text())
        assert manifest["artifacts"]
        digests.append({a["name"]: hashlib.sha256((out / a["path"]).read_bytes()).hexdigest()
                        for a in manifest["artifacts"]})
    assert digests[0] == digests[1]
    assert run.hits.read_text()


@pytest.mark.heavy
@pytest.mark.timing
def test_overhead_below_limit(tmp_path):
    source = textwrap.dedent('''\
        namespace app

        fn odd(x: u64) -> bool { x % 2 == 1 }

        pub fn main() -> u8 {
            let t = 0u64
            for i in 0u64..200000000 {
                if odd(i) {
                    t = t + 1
                }
            }
            if t == 100000000 { 0 } else { 1 }
        }
        ''')
    app = package(tmp_path / "app", 'Package {\n    name: "app"\n    entry: "app.main"\n}\n',
                  {"app.blood": source})
    run = report.Run(app, [app], False)
    (run.work / "ll").mkdir(parents=True)
    run.hits.touch()
    plain = build(app, tmp_path / "plain", dict(os.environ, PATH=BLOOD_PATH), tmp_path / "plaindb",
                  "app.main")
    run.build("app.main", tmp_path / "covered", app)

    def seconds(program: Path) -> float:
        times = []
        for _ in range(3):
            start = time.perf_counter()
            subprocess.run([program], check=True)
            times.append(time.perf_counter() - start)
        return min(times)

    assert seconds(tmp_path / "covered") <= T_COV_SLOW * seconds(plain)


@pytest.mark.heavy
def test_a_build_info_left_by_another_target_is_written_anew(tmp_path):
    (tmp_path / "workspace.blood").write_text(
        'Workspace {\n    members: ["apps/blood-probe"]\n    toolchain: "0.0.27"\n}\n')
    app = package(tmp_path / "apps" / "blood-probe",
                  'Package {\n    name: "blood-probe"\n    entry: "probe.cli.main"\n    caps: []\n}\n',
                  {"main.blood": "namespace probe.cli\n\nfn main() -> u8 { 0u8 }\n",
                   "build_info.blood": 'namespace probe.build\n\npub const TARGET: str = "plan9-mips"\n'})
    for other in ("bmat-cli", "bqchem-cli"):  # build.py writes the file of every app
        (tmp_path / "apps" / other / "src").mkdir(parents=True)
        (tmp_path / "apps" / other / "src" / "keep").write_text("")
    (tmp_path / "tools").mkdir()
    shutil.copy(TOOL.parent / "build.py", tmp_path / "tools" / "build.py")
    report.measure([app])
    copied = tmp_path / ".dev" / "coverage" / "tree" / "apps" / "blood-probe" / "src"
    assert f'TARGET: str = "{report.host_target()}"' in (copied / "build_info.blood").read_text()



def test_a_measured_test_may_take_longer_than_it_declares():
    assert report.limit_s(0) == report.TEST_TIMEOUT_S
    assert report.limit_s(60) == report.TEST_TIMEOUT_S
    assert report.limit_s(600) == 2400
