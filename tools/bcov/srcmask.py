"""Blank out strings and comments, so that tools which read source text see only code."""
from __future__ import annotations

import io
import re
import tokenize

LANGUAGES = {".py": "python", ".ts": "ts", ".tsx": "ts", ".js": "ts", ".blood": "blood"}

# After one of these a "/" starts a regular expression, not a division.
_REGEX_AFTER = re.compile(r"(?:^|[=(,:\[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|in|of))\s*$")


def _jsx_tag(src: str, i: int) -> bool:
    """Whether the "/" at `i` ends a JSX tag: `</Name>`, `</>`, or `{...} />` and `/>` on its line."""
    if src[i - 1:i] == "<":
        return src[i + 1:i + 2].isalpha() or src[i + 1:i + 2] == ">"
    before = src[src.rfind("\n", 0, i) + 1:i].rstrip()
    return src.startswith("/>", i) and (not before or before.endswith("}"))


def mask(source: str, language: str) -> str:
    """The source with the inside of every string and comment replaced by spaces.

    Length and line breaks are kept, so a position in the result is a position in the source.
    Code inside `${ }` of a template or an interpolated string stays visible.
    """
    if language == "python":
        return _mask_python(source)
    out = list(source)
    _scan(source, 0, out, language, in_braces=False)
    return "".join(out)


def _blank(out: list[str], start: int, end: int) -> None:
    for i in range(start, end):
        if out[i] != "\n":
            out[i] = " "


def _scan(src: str, i: int, out: list[str], language: str, in_braces: bool) -> int:
    """Masks code from `i`; inside `${` it returns at the closing brace."""
    depth = 0
    n = len(src)
    while i < n:
        c = src[i]
        if src.startswith("//", i):
            end = src.find("\n", i)
            end = n if end < 0 else end
            _blank(out, i, end)
            i = end
        elif src.startswith("/*", i):
            end = src.find("*/", i + 2)
            end = n if end < 0 else end + 2
            _blank(out, i, end)
            i = end
        elif language == "blood" and re.compile(r'r#*"').match(src, i):
            opening = re.compile(r'r(#*)"').match(src, i)
            close = '"' + opening.group(1)
            end = src.find(close, opening.end())
            end = n if end < 0 else end
            _blank(out, opening.end(), end)
            i = end + len(close)
        elif c in "\"'" or (c == "`" and language == "ts"):
            i = _string(src, i, out, language)
        elif c == "/" and language == "ts" and not _jsx_tag(src, i) and _REGEX_AFTER.search(src[max(0, i - 40):i]):
            end = i + 1
            in_class = False
            while end < n and src[end] != "\n" and (in_class or src[end] != "/"):
                if src[end] == "\\":
                    end += 1
                elif src[end] in "[]":
                    in_class = src[end] == "["
                end += 1
            _blank(out, i + 1, min(end, n))
            i = end + 1
        else:
            if in_braces:
                if c == "{":
                    depth += 1
                elif c == "}":
                    if depth == 0:
                        return i
                    depth -= 1
            i += 1
    return n


def _string(src: str, i: int, out: list[str], language: str) -> int:
    quote = src[i]
    interpolates = quote == "`" or (language == "blood" and quote == '"')
    start = i = i + 1
    while i < len(src) and src[i] != quote:
        if src[i] == "\\":
            i += 2
        elif interpolates and src.startswith("${", i):
            _blank(out, start, i)
            start = i = _scan(src, i + 2, out, language, in_braces=True) + 1
        else:
            i += 1
    _blank(out, start, min(i, len(src)))
    return i + 1


def _mask_python(source: str) -> str:
    out = list(source)
    starts = [0]
    for line in source.splitlines(keepends=True):
        starts.append(starts[-1] + len(line))
    middle = getattr(tokenize, "FSTRING_MIDDLE", None)
    for token in tokenize.generate_tokens(io.StringIO(source).readline):
        begin = starts[token.start[0] - 1] + token.start[1]
        end = starts[token.end[0] - 1] + token.end[1]
        if token.type == tokenize.COMMENT or (middle is not None and token.type == middle):
            _blank(out, begin, end)
        elif token.type == tokenize.STRING:
            quoted = re.match(r"(?s)[a-zA-Z]*(\"\"\"|'''|\"|')", token.string)
            _blank(out, begin + quoted.end(), end - len(quoted.group(1)))
    return "".join(out)
