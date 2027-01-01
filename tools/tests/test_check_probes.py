import copy
import json
import os
from pathlib import Path

import pytest

import check_probes as cp

REPO = Path(__file__).resolve().parents[2]
BINARY = Path(os.environ.get("BLOOD_PROBE")
              or REPO / "dist" / "bin" / cp.host_target() / "blood-probe")


def binary() -> Path:
    assert BINARY.is_file(), f"build it first: python3 tools/build.py blood-probe ({BINARY})"
    return BINARY


def test_ulp_distance():
    assert cp.ulp_distance(cp.bits(1.0), cp.bits(1.0)) == 0
    assert cp.ulp_distance(cp.bits(1.0), cp.bits(1.0) + 3) == 3
    assert cp.ulp_distance(cp.bits(-0.0), cp.bits(0.0)) == 0
    assert cp.ulp_distance(cp.bits(5e-324), cp.bits(-5e-324)) == 2
    assert cp.ulp_distance(cp.bits(float("nan")), cp.bits(1.0)) == float("inf")


def math_observed(fn: str, ulp: int) -> dict:
    want = cp.bits(2.0)
    return {"exit": 0, "expected_points": 1,
            "points": [{"fn": fn, "x_bits": 0, "want_bits": want, "got_bits": want + ulp}]}


@pytest.mark.parametrize(("fn", "ulp", "ok"), [
    ("sqrt", 0, True), ("sqrt", 1, False), ("exp", 4, True), ("exp", 5, False),
    ("ln", 5, False), ("erf", 5, False),
])
def test_math_limits(fn, ulp, ok):
    assert cp.judge("math", math_observed(fn, ulp))[0] is ok


def rows_of(tmp_path: Path, fixtures: Path) -> dict:
    out = tmp_path / "report.json"
    code = cp.main(["--target", cp.host_target(), "--binary", str(binary()),
                    "--fixtures", str(fixtures), "--out", str(out)])
    report = json.loads(out.read_text(encoding="utf-8"))
    return {"code": code, **{r["probe"]: r["ok"] for r in report["rows"]}}


@pytest.mark.heavy
def test_math_within_ulp(tmp_path):
    rows = rows_of(tmp_path, cp.FIXTURES)
    assert rows.pop("code") == 0
    extra = cp.AMD64_ROWS if cp.host_target() == "linux-amd64" else ()
    assert set(rows) == set(cp.ROWS + extra)
    assert all(rows.values())


@pytest.mark.heavy
def test_corrupted_fixture_fails(tmp_path):
    """F10: one expected bit pattern off by 1000 ulp."""
    data = json.loads(cp.FIXTURES.read_text(encoding="utf-8"))
    data["points"][20]["y_bits"] += 1000
    changed = tmp_path / "f64.json"
    changed.write_text(json.dumps(data), encoding="utf-8")
    rows = rows_of(tmp_path, changed)
    assert rows["code"] == 1
    assert rows["math"] is False


@pytest.mark.parametrize(("target", "host", "flags", "direct"), [
    ("linux-amd64", "linux-amd64", (), True),
    ("linux-amd64", "linux-amd64", ("--memory", "256m"), False),  # F11 on a Linux host
    ("linux-arm64", "macos-arm64", (), False),
    ("macos-arm64", "macos-arm64", (), True),
])
def test_when_the_probe_runs_in_a_container(target, host, flags, direct):
    assert cp.runs_directly(target, host, flags) is direct


def test_missing_row_fails():
    rows = [{"probe": name, "ok": True} for name in cp.ROWS]
    assert cp.passed(rows, "macos-arm64")
    assert not cp.passed(rows[:-1], "macos-arm64")
    assert not cp.passed(rows, "linux-amd64")  # no cpu row
    assert cp.passed([*rows, {"probe": "cpu", "ok": True}], "linux-amd64")


@pytest.mark.heavy
def test_args_round_trip(tmp_path):
    observed = cp.collect_args(cp.Target(cp.host_target(), binary(), tmp_path), cp.FIXTURES)
    assert observed["got"] == ["a", "b c", "", "é", "-x"]


def ndjson_observed() -> dict:
    floats = [cp.bits(0.1), cp.bits(-0.0)]
    lines = [json.dumps({"i": i, "text": cp.TEXT}) for i in range(cp.TEXT_LINES)]
    lines.append(json.dumps({"pad": "x" * (cp.LONG_LINE_BYTES - len('{"pad": ""}'))}))
    lines += [json.dumps({"x": cp.from_bits(b), "parsed_bits": b}) for b in floats]
    return {"exit": 0, "lines": lines, "floats": floats}


def flip_float_bit(o: dict) -> None:
    sent = o["floats"][0]
    o["lines"][-2] = json.dumps({"x": cp.from_bits(sent ^ 1), "parsed_bits": sent})


def change_digit(digest: str) -> str:
    return ("0" if digest[0] != "0" else "1") + digest[1:]


n = cp.ARRAY_N
ARRAYS = {"exit": 0, "out": {
    "n": n, "sum_bits": cp.bits(n * (n - 1) / 2), "copy_len": n // 4,
    "copy_sum_bits": cp.bits(float(sum(range(n // 4, n // 2)))), "ns": 1}}
STDIN = {"exit": 0, "len": 3, "sha256": "ab" * 32, "sent_len": 3, "sent_sha256": "ab" * 32,
         "over_exit": 1}
SHA = {"cases": [{"len": k, "exit": 0, "want": "cd" * 32, "got": "cd" * 32}
                 for k in cp.SHA_LENGTHS]}
ALLOC = {"refused": {"exit": 0, "stdout": '{"error":"budget_exceeded"}\n'},
         "allowed": {"exit": 0, "stdout": '{"ok":true,"mib":16,"sum":4096}\n'}}
UNCHECKED = {"exit": 137, "expect_exit": 137, "mib": 1024, "stdout": "", "stderr": ""}
CANCEL = {"first": {"state": "polling"}, "early": False, "second": {"state": "ack"},
          "ack_s": 0.02, "exit": 0}
BLAS = {"exit": 0, "a": [1, 2, 3, 4, 5, 6], "b": [1, 0, 0, 0, 0, 1, 0, 0],
        "c": [1.0, 2.0, 0.0, 0.0, 3.0, 4.0, 0.0, 0.0, 5.0, 6.0, 0.0, 0.0]}
CPU = {"blood_version_exit": 0, "math_exit": 0, "cpu_supported": True, "flags": "flags : avx2"}

CASES = [
    ("args", {"exit": 0, "sent": cp.ARGS, "got": cp.ARGS},
     lambda o: o.update(got=["blood-probe", *cp.ARGS])),
    ("math", math_observed("exp", 0), lambda o: o.update(points=[])),
    ("arrays", ARRAYS, lambda o: o["out"].update(sum_bits=cp.bits(n * (n - 1) / 2 + 1))),
    ("files", {"exit": 0, "data_sha256": "a", "target_sha256": "a", "entries": ["target"]},
     lambda o: o.update(entries=["target", "target.tmp"])),
    ("stdin", STDIN, lambda o: o.update(sha256=change_digit(o["sha256"]))),
    ("stdin", STDIN, lambda o: o.update(over_exit=0)),
    ("sha256", SHA, lambda o: o["cases"][3].update(got=change_digit(o["cases"][3]["got"]))),
    ("sha256", SHA, lambda o: o["cases"].pop()),
    ("ndjson", ndjson_observed(), flip_float_bit),
    ("ndjson", ndjson_observed(), lambda o: o["lines"].__setitem__(3, "{broken")),
    ("alloc", ALLOC, lambda o: o["refused"].update(stdout="")),
    ("alloc-unchecked", UNCHECKED, lambda o: o.update(exit=0)),
    ("alloc-unchecked", UNCHECKED, lambda o: o.update(exit=101)),
    ("cancel", CANCEL, lambda o: o.update(ack_s=1.1)),
    ("trap", {"exit": 101, "stdout": ""}, lambda o: o.update(exit=1)),
    ("blas", BLAS, lambda o: o["c"].__setitem__(5, 5.0)),
    ("cpu", CPU, lambda o: o.update(cpu_supported=False)),
]


@pytest.mark.parametrize(("probe", "right", "spoil"), CASES,
                         ids=[f"{c[0]}-{i}" for i, c in enumerate(CASES)])
def test_judge_rejects(probe, right, spoil):
    assert cp.judge(probe, copy.deepcopy(right))[0] is True
    wrong = copy.deepcopy(right)
    spoil(wrong)
    assert cp.judge(probe, wrong)[0] is False


def test_every_row_has_a_reject_case():
    assert {c[0] for c in CASES} == set(cp.ROWS) | set(cp.AMD64_ROWS)
