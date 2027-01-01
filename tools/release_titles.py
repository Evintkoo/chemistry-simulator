"""The titles of the tests that the suites run. trace.py and release_trace.py both read them here, so that
text inside a string, a comment or test data never counts as a test."""
from __future__ import annotations

import ast
import os
import re
from pathlib import Path

TEST_SOURCE = re.compile(r"_tests\.blood$|\.test\.tsx?$|_test\.ts$|\.spec\.ts$|^test_.*\.py$")
SKIP_DIRS = {"node_modules", "dist", "__pycache__", "target"}
DATA_DIRS = {"fixtures", "testdata"}
# What a row may name instead of a whole title: a test or gate ID that a title carries (T-M-S24, W06-13, E05).
ROW_ID = re.compile(r"(?:T-)?[A-Z]{1,3}\d*-[A-Z]?\d+(?:-[A-Z]?\d+)?|[A-Z]\d{2}")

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
    """The titles of the tests that the suites run, by file."""
    found = {}
    for folder, folders, files in os.walk(root):
        folders[:] = sorted(f for f in folders if f not in SKIP_DIRS | DATA_DIRS and not f.startswith("."))
        for name in sorted(files):
            if not TEST_SOURCE.search(name):
                continue
            path = Path(folder) / name
            read = python_titles if path.suffix == ".py" else blood_titles if path.suffix == ".blood" else script_titles
            text = path.read_text(encoding="utf-8", errors="replace")
            found[path.relative_to(root).as_posix()] = list(dict.fromkeys(
                title for raw in read(text) if (title := stable(raw))))
    return found


def named_in(name: str, text: str) -> bool:
    """`name` as a whole identifier: `foo` is not found in `foo_bar`."""
    # str.find instead of a lookbehind pattern, which scans the whole tree once for every name.
    part = re.compile(r"[\w-]")
    at = text.find(name)
    while at >= 0:
        end = at + len(name)
        if not (at and part.match(text[at - 1])) and not (end < len(text) and part.match(text[end])):
            return True
        at = text.find(name, at + 1)
    return False


def names_a_test(name: str, titles: set[str], joined: str) -> bool:
    """A whole title, or an ID that a title carries; `joined` is the titles, one a line."""
    return name in titles or (ROW_ID.fullmatch(name) is not None and named_in(name, joined))
