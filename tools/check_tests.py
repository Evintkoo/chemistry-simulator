"""Refuse weak tests and finished tasks without a review.

    python3 tools/check_tests.py [--plan NN]

Exit 0 when nothing is refused, 1 when something is, 2 on bad arguments.
"""
from __future__ import annotations

import argparse
import ast
import json
import re
import subprocess
import sys
import tokenize
from pathlib import Path

from bcov.srcmask import LANGUAGES, mask

REPO = Path(__file__).resolve().parents[1]
MIN_KILLED = 3
_TEST_FILE = re.compile(r"(?:\.(?:test|spec)\.tsx?|_test\.tsx?|(?:^|/)test_[^/]*\.py|_tests\.blood)$")
_NOT_TESTS = ("tests/quality/canary/", "tests/quality/blood-forms/", "docs/")
_SKIP = {
    "ts": r"(?<![\w.])(?:test|it|describe|suite|bench|Deno\.test)(?:\.\w+)*\.(?:skip|skipIf|runIf|only|todo|fixme|fails)\b"
          r"|(?<![\w.])(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(",
    "python": r"\bmark\s*\.\s*(?:skip|skipif|xfail)\b|\bpytest\s*\.\s*(?:skip|xfail|importorskip)\b"
              r"|\bunittest\s*\.\s*(?:skip\w*|expectedFailure)\b|@\s*skip\w*",
    "blood": r"@skip\b",
}
_MOCK = {
    "ts": r"(?<![\w.])vi\s*\.\s*(?:mock|doMock|fn|hoisted)\b|(?<![\w.])jest\s*\.",
    "python": r"\bunittest\s*\.\s*mock\b|\bfrom\s+unittest\s+import\b[^\n]*\bmock\b|\bMagicMock\b",
    "blood": r"\bMemFs\b",
}
_SNAPSHOT = r"\.\s*(?:toMatchSnapshot|toMatchInlineSnapshot|toHaveScreenshot|toThrowErrorMatchingSnapshot)\b"
_ASSERTION = r"(?<![\w$])(?:expect|assert)[\w$]*\s*(?:\.\s*\w+\s*)*[(<]"
_TS_TEST = re.compile(r"(?<![\w.$])(?:Deno\.test|test|it)(?P<each>(?:\.(?:each|concurrent|sequential|skip|only))*)\s*\(")
# The same switches as keys of a test call's options. Elsewhere `only:` is an ordinary key.
_TS_CALL = re.compile(r"(?<![\w.$])(?:Deno\.test|test|it|describe|suite|bench)(?:\.\w+)*\s*\(")
_TS_OPTION = re.compile(r"\b(?:skip|only|todo|ignore)\s*:(?!\s*false\b)")
_TS_HELPER = re.compile(r"(?<![\w.$])(?:function\s+(\w+)\s*(?:<[^>()]*>)?\(|const\s+(\w+)\s*=\s*(?:async\s*)?\()")
_BLOOD_TEST = re.compile(r'(?<![\w.])test\s*"[^"\n]*"\s*(?:\([^)]*\))?\s*\{')
_BLOOD_ASSERTION = (r"(?<![\w.])assert\b|\bverify\s*\.|\bstd\.test\.(?:expect|assert|fail)\w*"
                    r"|(?<![\w.])(?:expect|assert)\w*\s*[(<]|\.(?:assert_\w+)\s*\(")


def is_test_file(path: str) -> bool:
    return bool(_TEST_FILE.search(path)) and not path.startswith(_NOT_TESTS)


def _line(text: str, position: int) -> int:
    return text.count("\n", 0, position) + 1


def _closing(masked: str, opening: int) -> int:
    pairs = {"(": ")", "{": "}"}
    opener, closer = masked[opening], pairs[masked[opening]]
    depth = 0
    for i in range(opening, len(masked)):
        depth += 1 if masked[i] == opener else -1 if masked[i] == closer else 0
        if depth == 0:
            return i
    return len(masked)


def _ts_skip_options(masked: str):
    """Positions of skip switches in what a test call passes before its first function."""
    for match in _TS_CALL.finditer(masked):
        opening = match.end() - 1
        head = re.split(r"=>|\bfunction\b", masked[opening:_closing(masked, opening)])[0]
        yield from (opening + found.start() for found in _TS_OPTION.finditer(head))


def _ts_asserting_helpers(masked: str) -> set[str]:
    """Functions of this file whose own body asserts: a call to one is an assertion."""
    found = set()
    for match in _TS_HELPER.finditer(masked):
        after = _closing(masked, match.end() - 1) + 1
        opening = masked.find("{", after)
        # Between the parameters and the body stand only a return type and `=>`.
        if opening < 0 or ";" in masked[after:opening]:
            continue
        if re.search(_ASSERTION, masked[opening:_closing(masked, opening)]):
            found.add(match.group(1) or match.group(2))
    return found


def _ts_bodies(masked: str):
    """(position, body) of every test call; `test.each(table)(name, fn)` has its body second."""
    for match in _TS_TEST.finditer(masked):
        opening = match.end() - 1
        end = _closing(masked, opening)
        if ".each" in match.group("each"):
            following = re.compile(r"\s*\(").match(masked, end + 1)
            if following:
                opening = following.end() - 1
                end = _closing(masked, opening)
        yield match.start(), masked[opening:end]


def _python_bodies(source: str):
    """(line, has an assertion) of every `test_*` function."""
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) or not node.name.startswith("test"):
            continue
        asserts = False
        for child in ast.walk(node):
            if isinstance(child, ast.Assert):
                asserts = True
            elif isinstance(child, ast.Call):
                function = child.func
                name = getattr(function, "attr", getattr(function, "id", ""))
                owner = getattr(getattr(function, "value", None), "id", "")
                if name.startswith(("assert", "expect", "_assert", "_expect")) or (
                        owner == "pytest" and name in ("raises", "warns", "fail")):
                    asserts = True
        yield node.lineno, asserts


def check_source(path: str, source: str, own_modules: frozenset[str] = frozenset()):
    """(line, rule) for everything refused in one test file; also the number of tests in it."""
    language = LANGUAGES[Path(path).suffix]
    masked = mask(source, language)
    found: list[tuple[int, str]] = []
    for rule, patterns in (("skipped or focused test", _SKIP), ("mock", _MOCK)):
        found += [(_line(masked, m.start()), rule) for m in re.finditer(patterns[language], masked)]
    if language == "ts":
        found += [(_line(masked, at), "skipped or focused test") for at in _ts_skip_options(masked)]
    count = 0
    if language == "python":
        for line, asserts in _python_bodies(source):
            count += 1
            if not asserts:
                found.append((line, "test without an assertion"))
        for match in re.finditer(r"\bmonkeypatch\s*\.\s*setattr\s*\(\s*", masked):
            target = re.match(r"""["']?([A-Za-z_]\w*)""", source[match.end():])
            if target and target.group(1) in own_modules:
                found.append((_line(masked, match.start()), "mock"))
    elif language == "blood":
        for match in _BLOOD_TEST.finditer(masked):
            count += 1
            body = masked[match.end() - 1:_closing(masked, match.end() - 1)]
            if not re.search(_BLOOD_ASSERTION, body):
                found.append((_line(masked, match.start()), "test without an assertion"))
    else:
        helpers = _ts_asserting_helpers(masked)
        for start, body in _ts_bodies(masked):
            count += 1
            assertions = len(re.findall(_ASSERTION, body)) + sum(
                len(re.findall(rf"(?<![\w.$]){name}\s*\(", body)) for name in helpers)
            if not assertions:
                found.append((_line(masked, start), "test without an assertion"))
            elif len(re.findall(_SNAPSHOT, body)) >= assertions:
                found.append((_line(masked, start), "snapshot as the only check"))
        for match in re.finditer(r"\.\s*route(?:WebSocket)?\s*\(\s*", masked):
            argument = re.match(r"""(["'`/])((?:\\.|(?!\1).)*)""", source[match.end():])
            if source[match.end():match.end() + 1] == "/":
                argument_text = source[match.end():].split("\n")[0].replace("\\/", "/")
            else:
                argument_text = argument.group(2) if argument else ""
            if re.search(r"/(?:api|health)(?![\w-])", argument_text):
                found.append((_line(masked, match.start()), "page.route on the real API"))
    return sorted(set(found)), count


def _task_sections(plan: str):
    """(number, text) of every `### Task N:` section."""
    heads = list(re.finditer(r"(?m)^### Task (\d+):.*$", plan))
    for head in heads:
        rest = plan[head.end():]
        stop = re.search(r"(?m)^##{1,2} ", rest)
        yield int(head.group(1)), rest[:stop.start()] if stop else rest


def task_kind(text: str) -> str:
    """What a task changes, from its `**Files:**` paragraph: code, tests or documents."""
    files = re.search(r"(?ms)^\*\*(?:Files|Creates|Modifies)[^\n]*?\*\*(.*?)(?=^\*\*|^- \[|\Z)", text)
    if not files:
        return "code"
    paths = re.findall(r"`([^`]+)`", files.group(1))
    code = [p for p in paths if re.search(r"(?:\.(?:ts|tsx|py|blood)\b|(?:ts|tsx|py|blood)[,}])", p)
            and not is_test_file(p) and not p.startswith("tests/")]
    if code:
        return "code"
    if any(re.search(r"test|\.sql\b|images/|Dockerfile|compose", p) for p in paths):
        return "tests"
    return "documents"


def _is_ancestor(root: Path, commit: str) -> bool:
    done = subprocess.run(["git", "merge-base", "--is-ancestor", commit, "HEAD"], cwd=root,
                          capture_output=True)
    return done.returncode == 0


def check_record(root: Path, folder: Path, kind: str) -> list[str]:
    """What is wrong with the review record of one finished task."""
    record = folder / "review.json"
    if not record.is_file():
        return ["no review.json"]
    try:
        review = json.loads(record.read_text(encoding="utf-8"))
        wrong = []
        if review["plan"]["verdict"] != "pass":
            wrong.append("plan verdict is not pass")
        if not _is_ancestor(root, str(review["commit"])):
            wrong.append(f"commit {review['commit']} is not an ancestor of HEAD")
        if kind == "documents":
            return wrong
        for log in ("red.log", "green.log"):
            if not (folder / log).is_file():
                wrong.append(f"no {log}")
        red = folder / "red.log"
        if red.is_file() and not re.search(
                r"\bFAIL(?:ED)?\b|\b[1-9]\d* failed\b|\bfailed=[1-9]|(?i:\berror(?:\[\w+\])?:)",
                red.read_text(encoding="utf-8", errors="replace")):
            wrong.append("red.log shows no failed run")
        if review["tests"]["verdict"] != "pass":
            wrong.append("test verdict is not pass")
        if kind == "code":
            killed = [m for m in review["tests"]["mutants"] if m.get("killed_by")]
            if len(killed) < MIN_KILLED:
                wrong.append(f"{len(killed)} killed changes, {MIN_KILLED} needed")
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        return [f"review.json cannot be read: {error!r}"]
    return wrong


def check_reviews(root: Path, plan: str | None) -> list[str]:
    problems = []
    for path in sorted((root / "docs" / "superpowers" / "plans").glob("*.md")):
        number = re.match(r"\d{4}-\d\d-\d\d-(\d\d)-", path.name)
        if not number or (plan and number.group(1) != plan):
            continue
        for task, text in _task_sections(path.read_text(encoding="utf-8")):
            boxes = re.findall(r"(?m)^\s*- \[([ xX])\]", text)
            if not boxes or " " in boxes:
                continue
            folder = root / "release" / "evidence" / number.group(1) / "tasks" / f"T{task}"
            problems += [f"plan {number.group(1)} task {task}: {w}"
                         for w in check_record(root, folder, task_kind(text))]
    return problems


def tracked_files(root: Path) -> list[str]:
    listed = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "-z"], cwd=root,
                            capture_output=True, encoding="utf-8", check=True)
    return [p for p in listed.stdout.split("\0") if p and (root / p).is_file()]


def check(root: Path, plan: str | None = None) -> list[str]:
    files = tracked_files(root)
    own = frozenset(Path(f).stem for f in files if f.endswith(".py"))
    problems: list[str] = []
    tests = 0
    for name in files:
        if not is_test_file(name):
            continue
        source = (root / name).read_text(encoding="utf-8")
        try:
            found, count = check_source(name, source, own)
        # The tokenizer, which blanks the strings first, has an error class of its own.
        except (SyntaxError, tokenize.TokenError) as error:
            line = getattr(error, "lineno", None) or 1
            found, count = [(line, f"cannot be read: {getattr(error, 'msg', error.args[0])}")], 0
        tests += count
        problems += [f"{name}:{line} {rule}" for line, rule in found]
    if tests == 0:
        problems.append("no tests found")
    return problems + check_reviews(root, plan)


def main(argv: list[str] | None = None, root: Path = REPO) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--plan", choices=[f"{n:02d}" for n in range(1, 11)])
    args = parser.parse_args(argv)
    problems = check(root, args.plan)
    for problem in problems:
        print(problem)
    print(f"check_tests: {len(problems)} refused" if problems else "check_tests: ok")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
