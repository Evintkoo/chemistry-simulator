"""Writes specs/requirements/NN.yaml from the plans (A13); tools/trace.py checks what it wrote.

A row's tests are those the plan itself names for it: in the row, in the tasks whose Acceptance line
cites it, or in test files those lines name; else tests titled with the row's gate ID (M-G05). A row
that needs a measurement or a person (NEEDS) is proven only by passing evidence rows. Nothing is
proven by default: a row without a real test is written as `missing`.
"""
from __future__ import annotations

import ast
import json
import re
import sys
from pathlib import Path

import yaml

import trace as trace_tool

ROOT = Path(__file__).resolve().parents[1]
LIMIT = 12
DATA_DIRS = {"fixtures", "testdata"}
GATES = [f"A{n:02d}" for n in (*range(1, 17), 21, 22, 23, 24, 25, 26)]
EDITION_GATES = [f"{e}-A{n}" for e in "MQ" for n in range(17, 21)]
UX = "docs/specs/2026-12-31-ux-redesign.md"
MAIN_ONLY = ("the owner ordered all work directly on main (\"why u do it on the worktree, do it in main\"), "
             "so this cannot be produced honestly any more")
WAIVED = {
    "P00.H7": "no separate plan branches exist to merge in two orders: " + MAIN_ONLY,
    "P00.FR-5": "no separate plan branches exist to merge in any order: " + MAIN_ONLY,
    "P06.H1": "no separate plan branches exist to merge in two orders: " + MAIN_ONLY,
    "P00.TASK-LOGS": "the red then green log of each task was not recorded: " + MAIN_ONLY,
}
SUPERSEDED = {
    "P05.FR-15": (f"{UX} §2", "the queue page is gone: /jobs redirects to My simulations, where Continue is"),
    "P05.FR-17": (f"{UX} §5", "deleted simulations are restored on My simulations, not on the start page"),
    "P05.FR-19": (f"{UX} §4", "Home shows examples and the last three runs, not recent projects"),
}
# Rows whose proof is a run or a person: the acceptance gates whose evidence rows must pass.
NEEDS = {
    "P00.H3": ["A06"], "P00.H4": ["A08"], "P00.H5": ["A09"], "P00.H6": ["A26"], "P00.NFR-1": ["A01", "A15", "A25"],
    "P00.NFR-2": ["A11"], "P00.FR-4": ["A10"], "P03.QNFR-01": ["A15"], "P04.NFR-402": ["A25"], "P09.H1": ["A10"], "P09.H2": ["A08"], "P09.H4": ["A26"],
    "P09.H5": ["A11"], "P09.H7": ["A01", "A02", "A03", "A04", "A15", "A25"], "P09.H8": ["A09"], "P09.H9": ["A06"],
    "P09.FR-901": ["A10"], "FR-4": ["A10"], "NFR-1": ["A01", "A02", "A03", "A04", "A15", "A25"],
    "M-S14": ["A09"], "Q-S14": ["A09"],
}
# Rows whose proof is a report that a long run writes.
REPORTS = {
    "P00.H1": "release/evidence/01/probes/summary.json", "P00.H8": "release/evidence/10/coverage.json",
    "P00.FR-6": "release/evidence/10/coverage.json", "P05.NFR-5": "release/evidence/10/coverage.json",
    "P00.FR-7": "release/reviews/summary.json", "P10.FR-1009": "release/evidence/10/coverage.json",
    "P10.H6": "release/evidence/10/coverage.json", "P10.H7": "release/evidence/10/mutate.json",
}
# Program IDs whose tests plan 09 names (Part 2, "Requirement to test map").
NAMED = {
    "FR-1": ["test_release_rejects_uncovered"], "FR-2": ["T-FR-2 only accepted values look accepted"],
    "NFR-2": ["test_same_arch_refused"],
    **{f"{e}-S{n}": titles for e in "MQ" for n, titles in (
        (11, ["T-S11 worker cannot reach app", "T-S11 no outbound packet"]),
        (12, ["T-S12 foreign origin changes nothing", "T-S12 hostile upload stores nothing"]),
        (16, ["T-S16 upgrade then undo", "test_round_trip_equal"]),
        (23, ["T-S16 upgrade then undo", "test_round_trip_equal"]),
        (18, ["test_marker_never_in_logs"]))},
}
# The owner's local scope leaves out S20 (tenants) and S15 (a hosted, signed release).
NOT_APPLICABLE = ["M-S20", "Q-S20", "M-S15", "Q-S15"]
# Rows that hold in another form than the plan states them.
PARITY = ("plan 07's parity row is changed by plan 02's engine: a 1 MiB budget is refused by `bmat estimate`, not "
          "`validate`, and two species are `unsupported_model`, not `invalid_shape`")
NOTES = {"P07.H2": PARITY, "P07.FR-3": PARITY}
# Rows whose plan names no test that exists under that name: the tests that do prove them.
MAPPED: dict[str, list[str]] = {
    "P00.FR-1": ["test_release_rejects_uncovered"],
    "P00.FR-2": ["T-FR-2 only accepted values look accepted"],
    "P00.F3": ["fock_exchange_half"],
    "P00.F4": ["linux: a killed worker is interrupted, or oom_killed when the counter rose"],
    "P00.F5": ["a second scheduler exits 3 and changes nothing"],
    "P00.F6": ["max_iterations_one_is_nonconverged"],
    "P00.F7": ["T-S12 foreign origin changes nothing"],
    "P00.F10": ["test_untested_file_is_zero_percent"],
    "P00.F11": ["test_always_passing_tests_exit_1"],
    "P01.F9": ["test_old_cpu_stops_build_with_message"],
    "P02.FR-M02": ["beyond_cutoff_zero", "finite_difference_all_modes"],
    "P02.FR-M03": ["verlet equals direct over 1000 cases"],
    "P02.FR-M04": ["mc_has_no_time", "has no time, momentum or kinetic energy for Monte Carlo"],
    "P03.QFR-03": ["p_order_xyz"],
    "P03.QFR-04": ["s_overlap_analytic", "s_kinetic_analytic", "s_attraction_analytic", "ssss_analytic", "self_overlap_is_one"],
    "P03.QFR-05": ["jk_identical_across_providers"],
    "P03.QFR-07": ["max_iterations_one_is_nonconverged", "nonconverged_summary_has_no_energy"],
    "P03.QFR-10": ["config_digest_mismatch", "field_cancel", "E05 a running direct scf of 64 AOs cancels in time"],
    "P04.FR-409": ["a study creates all of its jobs or none, and comparisons are checked"],
    "P04.F1": ["F1 a flipped byte of positions.bsar is refused and logged"],
    "P04.F6": ["F6: a scheduler killed mid-run is followed by interrupted scheduler_restart"],
    "P05.FR-2": ["text reaches 4.5:1 and controls reach 3:1"],
    "P05.FR-20": ["shows the retention days and changes the theme with If-Match", "states the retention days"],
    "P05.NFR-4": ["glides between states and draws only on demand", "T-S13 finished app within budgets: orbit and idle"],
    "P05.H7": ["falls back to the flat view when the context is lost", "logs one entry for a lost context"],
    "P05.F5": ["falls back to the flat view when the context is lost", "logs one entry for a lost context"],
    "P09.F13": ["T-S11 worker cannot reach app"],
    "P10.FR-1002": ["test_container_and_host_paths_join", "test_same_line_hit_in_one_of_two_reports_is_hit"],
    "P10.FR-1003": ["test_plan_filter_uses_ownership"],
    "P10.FR-1005": ["test_marker_fails", "test_python_marker_fails"],
    "P10.FR-1007": ["test_constraint_inventory_gap_fails"],
}

QUOTED = re.compile(r"`([^`\n]+)`")
TAG = re.compile(r"\b(?:T-)?[MQ]-[A-HSD]\d{2}\b|\bE-[MQ]\d{2}\b")


# One token of TypeScript or Blood: a comment, a string, a name or any other character. A quote that does
# not close on its line (an apostrophe in JSX text) is an ordinary character.
TOKEN = re.compile(r"""(?P<skip>//[^\n]*|/\*.*?\*/|\s+)|(?P<string>"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')"""
                   r"""|(?P<name>[A-Za-z_$][\w$]*)|(?P<other>.)""", re.S)
REGEX = re.compile(r"/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n\[])+/")
# After one of these a `/` starts a regular expression, not a division.
BEFORE_REGEX = {"", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", "}", ";", "+", ">", "return"}
# `test.skip`, `it.todo` and `test.describe` name nothing that runs.
MODIFIERS = {"only", "each", "for", "concurrent", "sequential", "serial", "fails", "runIf", "skipIf"}


def template(text: str, at: int) -> int:
    """The end of the template string that starts at `at`, with the templates inside its `${...}`."""
    at += 1
    depth = 0
    while at < len(text):
        if text[at] == "\\":
            at += 1
        elif depth == 0 and text[at] == "`":
            return at + 1
        elif text.startswith("${", at):
            depth += 1
            at += 1
        elif depth and text[at] == "`":
            at = template(text, at) - 1
        elif depth and text[at] == "{":
            depth += 1
        elif depth and text[at] == "}":
            depth -= 1
        at += 1
    return at


def tokens(text: str) -> list[tuple[str, str]]:
    """(kind, text) of the code; what is inside a string or a comment is never looked at again."""
    found: list[tuple[str, str]] = []
    at = 0
    while at < len(text):
        previous = found[-1][1] if found else ""
        if text[at] == "`":
            end = template(text, at)
            found.append(("string", text[at:end]))
            at = end
        elif (text[at] == "/" and text[at + 1:at + 2] not in ("/", "*") and previous in BEFORE_REGEX
              and (match := REGEX.match(text, at))):
            found.append(("string", "/"))
            at = match.end()
        else:
            match = TOKEN.match(text, at)
            if match.lastgroup != "skip":
                found.append((match.lastgroup, match[0]))
            at = match.end()
    return found


def closing(found: list[tuple[str, str]], at: int) -> int:
    """The token after the bracket that opens at `at` closes."""
    depth = 0
    while at < len(found):
        depth += {"(": 1, ")": -1}.get(found[at][1], 0)
        at += 1
        if depth == 0:
            break
    return at


def script_titles(text: str) -> list[str]:
    """The titles of `test(...)`, `it(...)` and `Deno.test(...)` calls."""
    found = tokens(text)
    word = [t for _, t in found] + [""] * 5
    titles = []
    for at, (kind, name) in enumerate(found):
        # `x.test(...)` is a method of x, mostly a regular expression's; only Deno's declares a test.
        if kind != "name" or name not in ("test", "it") or (at and word[at - 1] == "." and word[at - 2] != "Deno"):
            continue
        at += 1
        while word[at] == "." and word[at + 1] in MODIFIERS:
            parameters = word[at + 1] in ("each", "for", "runIf", "skipIf")
            at += 2
            if parameters and word[at] == "(":
                at = closing(found, at)
            elif parameters and at < len(found) and word[at].startswith("`"):
                at += 1
        if word[at] != "(":
            continue
        at += 1
        if word[at:at + 3] == ["{", "name", ":"]:
            at += 3
        if at < len(found) and found[at][0] == "string" and len(word[at]) > 2:
            titles.append(word[at][1:-1])
    return titles


def blood_titles(text: str) -> list[str]:
    found = tokens(text)
    return [found[at + 1][1][1:-1] for at, (kind, name) in enumerate(found[:-1])
            if kind == "name" and name == "test" and found[at + 1][1].startswith('"')]


def python_titles(text: str) -> list[str]:
    """The test functions and methods that pytest collects."""
    return [node.name for node in ast.walk(ast.parse(text))
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name.startswith("test_")]


PLACEHOLDER = re.compile(r"\$\{|\$[A-Za-z]|%[sdio#j]")
TEST_ID = re.compile(r"(?:(?:[A-Z]\d{2}-\d{2}|T-[A-Z]+-[A-Z]?\d+|[EFK]\d{2}(?:-[EFK]\d{2})?)\s+)+")


def stable(title: str) -> str | None:
    """The part of a title that a row can name. A template title changes whenever its parameters do:
    its test IDs stay, else the words before the first parameter; with neither it is no name at all."""
    found = PLACEHOLDER.search(title)
    if not found:
        return title
    if ids := TEST_ID.match(title):
        return ids[0].strip()
    words = title[:found.start()].rsplit(" ", 1)[0].strip()
    return words if " " in words else None


def titles_by_file(root: Path) -> dict[str, list[str]]:
    """The titles of the tests that the suites run, by file; data for tests is not a test."""
    found = {}
    for path in sorted(root.rglob("*")):
        relative = path.relative_to(root)
        if (not trace_tool.TEST_SOURCE.search(path.name) or not path.is_file()
                or any(p in trace_tool.SKIP_DIRS or p in DATA_DIRS or p.startswith(".") for p in relative.parts)):
            continue
        read = python_titles if path.suffix == ".py" else blood_titles if path.suffix == ".blood" else script_titles
        text = path.read_text(encoding="utf-8", errors="replace")
        found[relative.as_posix()] = list(dict.fromkeys(name for title in read(text) if (name := stable(title))))
    return found


def named(text: str, files: dict[str, list[str]], titles: set[str]) -> tuple[list[str], list[str]]:
    """The test titles `text` quotes, and the titles of the test files it names."""
    direct, by_file = [], []
    for token in QUOTED.findall(text):
        inner = re.search(r"'([^']+)'$", token)
        token = inner[1] if inner else token.removeprefix("title ")
        if token in titles:
            direct.append(token)
        elif tool := re.fullmatch(r"tools/(?:[\w/]*/)?(\w+)\.py", token.split(" ")[0]):
            by_file += files.get(f"tools/tests/test_{tool[1]}.py", [])
        elif trace_tool.TEST_SOURCE.search(token):
            for path, found in files.items():
                if path == token or path.endswith("/" + token):
                    by_file += found
    return direct, by_file


PROGRAM_REFERENCE = re.compile(r"\bprogram ((?:(?:FR-|H|F)[0-9]+(?:, | and )?)+)")


def cited(acceptance: str, program: bool = False) -> set[str]:
    """The rows an Acceptance line names, with `F1 to F3` spelled out; with `program`, only those
    written as `program F8`, which are rows of the program plan and not of this one."""
    acceptance = (" ".join(PROGRAM_REFERENCE.findall(acceptance)) if program
                  else PROGRAM_REFERENCE.sub("", acceptance))
    ids = set(re.findall(r"\b(?:[QM]?N?FR-[A-Z]?[0-9.]*[0-9]|H[0-9]+|F(?:-M)?[0-9]+)\b", acceptance))
    for prefix, low, _, high in re.findall(r"\b(H|F|F-M)([0-9]+) to (H|F|F-M)([0-9]+)\b", acceptance):
        ids |= {f"{prefix}{n}" for n in range(int(low), int(high) + 1)}
    return ids


def task_blocks(plan: str, row: str, program: bool = False) -> list[str]:
    return [block for block in re.split(r"(?m)^(?=### Task )", plan)
            if block.startswith("### Task ")
            and any(row in cited(line, program) for line in block.splitlines()
                    if line.startswith("**Acceptance:**"))]


def plan_tests(plan: str, row: str, files: dict[str, list[str]], titles: set[str],
               others: list[str] = ()) -> list[str]:
    own = [line for line in plan.splitlines()
           if re.match(rf"(?:- (?:\*\*)?{re.escape(row)}\b|\| *{re.escape(row)} *\|)", line)]
    # Given/When/Then rows carry the requirement in their fourth column and the test in their fifth.
    traced = [line for line in plan.splitlines()
              if len(cells := line.split("|")) >= 7 and row in re.split(r"[ ,]+", cells[4].strip())]
    # `others` are the other plans: their tasks may prove a program row, written `program F8`.
    tasks = task_blocks(plan, row) + [block for text in others for block in task_blocks(text, row, program=True)]
    for texts in (own + traced, tasks):
        found = [named(text, files, titles) for text in texts]
        if direct := [t for d, _ in found for t in d]:
            return list(dict.fromkeys(direct))[:LIMIT]
        if by_file := [t for _, f in found for t in f]:
            return list(dict.fromkeys(by_file))[:LIMIT]
    tags = {t for line in own for t in TAG.findall(line)}
    return tagged(tags, titles)


def tagged(tags: set[str], titles: set[str]) -> list[str]:
    return sorted(t for t in titles if any(trace_tool.named_in(tag, t) for tag in tags))[:LIMIT]


def gate_evidence(root: Path) -> dict[str, tuple[str, list[str]]]:
    """gate -> (pass or fail, the row files): a gate passes when it has rows and none of them fails."""
    found: dict[str, tuple[set[str], list[str]]] = {}
    for path in sorted((root / "release" / "evidence" / "09").rglob("*gates.json")):
        for row in json.loads(path.read_text(encoding="utf-8")):
            statuses, files = found.setdefault(row.get("gate"), (set(), []))
            statuses.add(row.get("status"))
            files.append(path.relative_to(root).as_posix())
    return {gate: ("pass" if statuses <= {"pass", "not_applicable"} else "fail", list(dict.fromkeys(files)))
            for gate, (statuses, files) in found.items()}


def by_gates(ident: str, gates: list[str], evidence: dict, tests: list[str]) -> dict:
    absent = [g for g in gates if evidence.get(g, ("",))[0] != "pass"]
    if absent:
        return {"id": ident, "status": "missing", "reason": f"no passing evidence row for {', '.join(absent)}",
                **({"tests": tests} if tests else {})}
    files = list(dict.fromkeys(f for g in gates for f in evidence[g][1]))
    return {"id": ident, "status": "proven", **({"tests": tests} if tests else {}), "evidence": files}


def entry(root: Path, ident: str, tests: list[str], evidence: dict) -> dict:
    if ident in NOT_APPLICABLE:
        return {"id": ident, "status": "not_applicable", "reason": "LOCAL"}
    if ident in WAIVED:
        return {"id": ident, "status": "waived", "reason": WAIVED[ident]}
    if ident in SUPERSEDED:
        section, reason = SUPERSEDED[ident]
        return {"id": ident, "status": "superseded", "section": section, "reason": reason}
    if ident in NEEDS:
        return by_gates(ident, NEEDS[ident], evidence, tests)
    if ident in REPORTS:
        path = REPORTS[ident]
        if trace_tool.filled(root, path):
            return {"id": ident, "status": "proven", "evidence": [path]}
        return {"id": ident, "status": "missing", "reason": f"{path} has not been written"}
    if tests:
        return {"id": ident, "status": "proven", "tests": tests}
    return {"id": ident, "status": "missing", "reason": "no existing test is named for this row"}


def noted(found: dict) -> dict:
    return {**found, "note": NOTES[found["id"]]} if found["id"] in NOTES else found


def build(root: Path) -> dict[str, list[dict]]:
    files = titles_by_file(root)
    titles = {t for found in files.values() for t in found}
    evidence = gate_evidence(root)
    plans = {number: path for path in sorted((root / "docs" / "superpowers" / "plans").glob("*.md"))
             for number in [path.name.split("-")[3]]}
    documents = {}
    texts = {number: path.read_text(encoding="utf-8") for number, path in plans.items()}
    for number, rows in trace_tool.plan_rows(root).items():
        others = [text for n, text in texts.items() if n != number] if number == "00" else []
        documents[number] = [
            entry(root, ident, [t for t in MAPPED.get(ident, []) if t in titles] or plan_tests(texts[number], ident.split(".", 1)[1], files, titles,
                                                               others), evidence)
            for ident in rows]
    program = []
    for ident in trace_tool.PROGRAM_IDS:
        tests = NAMED.get(ident) or tagged({f"T-{ident}"}, titles)
        program.append(entry(root, ident, [t for t in tests if t in titles], evidence))
    documents.setdefault("00", []).extend([entry(root, "P00.TASK-LOGS", [], evidence), *program])
    gates = documents.setdefault("09", [])
    for gate in GATES:
        if gate == "A23":
            gates.append({"id": gate, "status": "not_applicable", "reason": "LOCAL"})
        else:
            gates.append(by_gates(gate, [gate], evidence, []))
    for number, edition in (("07", "M"), ("08", "Q")):
        documents.setdefault(number, []).extend(
            by_gates(g, [g], evidence, []) for g in EDITION_GATES if g.startswith(edition))
    return documents


def main(argv: list[str] | None = None, *, root: Path = ROOT) -> int:
    if argv if argv is not None else sys.argv[1:]:
        print("usage: release_trace.py", file=sys.stderr)
        return 2
    folder = root / "specs" / "requirements"
    folder.mkdir(parents=True, exist_ok=True)
    counts: dict[str, int] = {}
    for number, entries in sorted(build(root).items()):
        head = "# Written by tools/release_trace.py from the plans and the evidence; do not edit.\n"
        body = yaml.safe_dump({"requirements": [noted(e) for e in entries]}, sort_keys=False, allow_unicode=True, width=110)
        (folder / f"{number}.yaml").write_text(head + body, encoding="utf-8")
        for found in entries:
            counts[found["status"]] = counts.get(found["status"], 0) + 1
    print(json.dumps(counts, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
