import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from srcmask import mask  # noqa: E402

CASES = [
    ("blood", 'let a = "x { y" // z }', 'let a = "     "' + " " * 7),
    ("blood", 'let a = "n ${f(1)} m" + 2', 'let a = "  ${f(1)}  " + 2'),
    ("blood", 'let a = r#"a "b" c"# + 1', 'let a = r#"       "# + 1'),
    ("ts", "const r = /a\\/b{/.test(s); /* { */", "const r = /     /.test(s);        "),
    ("ts", "const t = `a${b}c`; const d = e / f;", "const t = ` ${b} `; const d = e / f;"),
    ("python", 'x = "a#b"  # c\ny = """d\ne"""\n', 'x = "   "     \ny = """ \n """\n'),
]


@pytest.mark.parametrize("language,source,expected", CASES)
def test_strings_and_comments_are_blanked(language, source, expected):
    masked = mask(source, language)
    assert masked == expected
    assert len(masked) == len(source)


@pytest.mark.parametrize("tag", ['<P a={b} />', '<P a={b}\n/>', '<p>x</p>', '<>x</>', '<P a="x" />'])
def test_a_jsx_tag_end_is_not_the_start_of_a_regex(tag):
    source = f"render({tag}); expect(1);"
    assert mask(source, "ts").endswith("); expect(1);")


def test_a_regex_that_starts_with_a_closing_angle_is_still_masked():
    assert mask('x.replace(/>/g, y)', "ts") == 'x.replace(/ /g, y)'
