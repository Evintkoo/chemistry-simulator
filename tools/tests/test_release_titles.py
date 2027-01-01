"""release_titles.py: what is a test title and what is only text."""
from __future__ import annotations

import pytest

import release_titles as titles


def test_a_template_title_is_named_by_its_ids_or_its_words():
    assert titles.stable("W06-13 T-M-S10 ${theme} at ${width}") == "W06-13 T-M-S10"
    assert titles.stable("stale after the server is ${done}") == "stale after the server is"
    assert titles.stable("parity: ${c.name}") is None
    assert titles.stable("${m.text()} ${url}") is None
    assert titles.stable("adds %i to a list") is None
    assert titles.stable("a plain title") == "a plain title"


@pytest.mark.parametrize("code,found", [
    ('test("a", f)', ["a"]), ('it.only("a", f)', ["a"]), ('test.concurrent.each([[1]])("a %i", f)', ["a %i"]),
    ('it.each`\n  x\n  ${1}\n`("a", f)', ["a"]), ('test.for([["(", 1]])("a", f)', ["a"]),
    ('test.runIf(x)("a", f)', ["a"]), ('Deno.test({ name: "a", fn })', ["a"]), ("test(`a`, f)", ["a"]),
    ('test.describe("a", f)', []), ('test.todo("a")', []), ('x.test("a")', []), ('test(name, f)', []),
    ('test("", f)', []), ('const test = 1', []), ('test', []), ('test.each', []), ('test.only(', []),
    ('const s = `${ `test("in", f)` } ${ {a: 1}.a } \\` test("in", f)`; test("a", f)', ["a"]),
    ('const s = `never closed test("in", f)', []), ('x = /[/]test("in")/; y = 1 / 2; test("a", f)', ["a"]),
    ('<p>it\'s</p>; test("a", f)', ["a"]), ('/* test("in", f) */ // test("in", f)\ntest("a", f)', ["a"]),
])
def test_script_titles(code, found):
    assert titles.script_titles(code) == found


def test_blood_and_python_titles():
    assert titles.blood_titles('test "a" {\n  let test = 1\n  let s = "test \\"b\\""\n}\n// test "c"\n') == ["a"]
    assert titles.blood_titles("test") == []
    code = "class TestX:\n    def test_a(self): pass\nasync def test_b(): pass\ndef helper(): 'def test_c(): pass'\n"
    assert sorted(titles.python_titles(code)) == ["test_a", "test_b"]


def test_only_the_titles_of_real_test_files_are_read(tmp_path):
    for path in ("src/a.test.ts", "src/b.ts", "src/testdata/c.test.ts", "node_modules/d.test.ts", ".dev/e.test.ts"):
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(f'test("{path}", f)\ntest("{path}", f)\n', encoding="utf-8")
    assert titles.titles_by_file(tmp_path) == {"src/a.test.ts": ["src/a.test.ts"]}


def test_a_name_is_a_whole_title_or_an_id_in_one():
    found = {"runs T-M-S24 here", "test_one"}
    joined = "\n".join(sorted(found))
    assert all(titles.names_a_test(n, found, joined) for n in ("test_one", "T-M-S24"))
    assert not any(titles.names_a_test(n, found, joined) for n in ("runs", "test", "T-M-S2", "T-M-S25"))
    assert titles.named_in("a-b", "xa-b a-b") and not titles.named_in("a", "ab ba a_")


def test_a_for_with_unclosed_parameters_names_nothing():
    assert titles.script_titles('test.for([1]') == []
