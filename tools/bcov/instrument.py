"""Put a recorder at the start of every source block of the LLVM text that Blood generates."""
from __future__ import annotations

import hashlib
import os
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

_DEFINE = re.compile(r'^define .*?@("?)([^\s"(]+)\1\(')
_LABEL = re.compile(r"^([A-Za-z0-9_.$-]+):")
_SITE = re.compile(r"bb_\d+$")
_DBG = re.compile(r"!dbg !(\d+)")
_TARGET = re.compile(r"label %([A-Za-z0-9_.$-]+)")
_META = re.compile(r"^!(\d+) = (?:distinct )?!(\w+)\((.*)\)\s*$")
_CLEANUP = re.compile(r"@__blood_(?:drop|release|dispose|free)\w*\(")
_TRAP = re.compile(r"@__blood_trap\w*\(")
_DECLARATIONS = (
    ("open", "declare i32 @open(ptr, i32, ...)"),
    ("write", "declare i64 @write(i32, ptr, i64)"),
    ("close", "declare i32 @close(i32)"),
    ("strlen", "declare i64 @strlen(ptr)"),
)
_RECORDER = """
@.bcov.path = private constant [{size} x i8] c"{path}\\00"
define private void @bcov_hit(ptr %s) noinline {{
e:
  %done = load atomic i8, ptr %s monotonic, align 1
  %known = icmp ne i8 %done, 0
  br i1 %known, label %r, label %f
f:
  %old = atomicrmw xchg ptr %s, i8 1 monotonic
  %seen = icmp ne i8 %old, 0
  br i1 %seen, label %r, label %a
a:
  %fd = call i32 (ptr, i32, ...) @open(ptr @.bcov.path, i32 {flags}, i32 420)
  %bad = icmp slt i32 %fd, 0
  br i1 %bad, label %r, label %c
c:
  %t = getelementptr i8, ptr %s, i64 1
  %l = call i64 @strlen(ptr %t)
  %w = call i64 @write(i32 %fd, ptr %t, i64 %l)
  %x = call i32 @close(i32 %fd)
  br label %r
r:
  ret void
}}
"""


@dataclass
class Block:
    site: str
    file: str
    line: int
    column: int
    kind: str  # "source" or "compiler"
    from_: list[str] = field(default_factory=list)
    function: str = ""
    function_line: int = 0
    lines: list[int] = field(default_factory=list)


class BlockError(Exception):
    """A block of our code that cannot be placed in a source file."""


def mangled(package: str) -> str:
    """The part of a symbol that names a package: `blood-core` -> `blood$blood_core_`."""
    return "blood$" + package.replace("-", "_") + "_"


def _ours(symbol: str, prefixes: list[str]) -> bool:
    return any(mangled(p) in symbol for p in prefixes)


def _escape(data: bytes) -> str:
    return "".join(chr(b) if 32 <= b < 127 and b not in b'"\\' else f"\\{b:02X}" for b in data)


def instrument(ll: str, prefixes: list[str], hits_path: str) -> str:
    """The same module, with a call to the recorder first in each `bb_N` of our functions."""
    out: list[str] = []
    sites: list[tuple[str, str]] = []
    function: str | None = None
    pending: str | None = None
    for line in ll.splitlines(keepends=True):
        if pending is not None and " = phi " not in line:
            name = "@.bcov." + hashlib.sha1(pending.encode()).hexdigest()
            sites.append((name, pending))
            out.append(f"  call void @bcov_hit(ptr {name})\n")
            pending = None
        defined = _DEFINE.match(line)
        if defined:
            function = defined.group(2) if _ours(defined.group(2), prefixes) else None
        out.append(line)
        label = _LABEL.match(line)
        if function and label and _SITE.match(label.group(1)):
            pending = f"{function}:{label.group(1)}"
        if line.startswith("}"):
            function = None
    if not sites:
        return ll
    text = "".join(out)
    for symbol, declaration in _DECLARATIONS:
        if not re.search(rf"^(?:declare|define)\b.*@{symbol}\(", text, re.M):
            out.append(f"\n{declaration}\n")
    path = hits_path.encode()
    flags = 521 if sys.platform == "darwin" else 1089  # O_WRONLY | O_CREAT | O_APPEND
    out.append(_RECORDER.format(size=len(path) + 1, path=_escape(path), flags=flags))
    for name, site in sites:
        # Byte 0 is the "already recorded" flag; the text that gets appended follows it.
        data = b"\0" + site.encode() + b"\n\0"
        out.append(f'{name} = private global [{len(data)} x i8] c"{_escape(data)}"\n')
    return "".join(out)


class _Metadata:
    def __init__(self, ll: str) -> None:
        self.nodes: dict[str, tuple[str, str]] = {}
        for line in ll.splitlines():
            found = _META.match(line)
            if found:
                self.nodes[found.group(1)] = (found.group(2), found.group(3))

    def field(self, node: str, name: str) -> str | None:
        found = re.search(rf'\b{name}: (?:"((?:[^"\\]|\\.)*)"|!?(\d+))', self.nodes[node][1])
        return (found.group(1) if found.group(1) is not None else found.group(2)) if found else None

    def location(self, node: str) -> tuple[str, int, int] | None:
        """(file, line, column) of a DILocation, or None when it has no source line."""
        kind, _ = self.nodes.get(node, ("", ""))
        if kind != "DILocation":
            return None
        line = int(self.field(node, "line") or 0)
        if line == 0:
            return None
        scope = self.field(node, "scope")
        while scope is not None and self.field(scope, "file") is None:
            scope = self.field(scope, "scope")
        if scope is None:
            return None
        return self.path(self.field(scope, "file")), line, int(self.field(node, "column") or 0)

    def path(self, file_node: str) -> str:
        return os.path.join(self.field(file_node, "directory") or "",
                            self.field(file_node, "filename") or "")


@dataclass
class _Raw:
    """A `bb_N` with the helper blocks Blood generates inside it (checks, growth, drop flags)."""

    label: str
    body: list[str] = field(default_factory=list)

    @property
    def conditionals(self) -> list[tuple[str, list[str]]]:
        """(instruction line, `bb_N` targets) of every conditional jump between source blocks."""
        found = []
        for i, line in enumerate(self.body):
            text = line.strip()
            if not (text.startswith("br i1 ") or text.startswith("switch ")):
                continue
            end = i
            while text.startswith("switch ") and "]" not in self.body[end]:
                end += 1
            targets = [t for t in _TARGET.findall("".join(self.body[i:end + 1])) if _SITE.match(t)]
            if targets:
                found.append((self.body[end], targets))
        return found

    @property
    def jump(self) -> str | None:
        """Where the block goes when it takes no decision."""
        if self.conditionals:
            return None
        for line in reversed(self.body):
            found = re.match(r"\s*br label %(bb_\d+)\b", line)
            if found:
                return found.group(1)
        return None

    @property
    def only_traps(self) -> bool:
        leaves = self.jump or self.conditionals or any(x.strip().startswith("ret ") for x in self.body)
        return not leaves and any(_TRAP.search(x) for x in self.body)

    @property
    def cleans_up(self) -> bool:
        """Only drops moved values and jumps on."""
        calls = [x for x in self.body if " call " in f" {x.strip()}" and "@llvm." not in x]
        writes = any(x.strip().startswith("store ") or "@llvm.mem" in x for x in self.body)
        return bool(calls) and not writes and self.jump is not None and all(
            _CLEANUP.search(x) for x in calls)


def _functions(ll: str):
    """(symbol, subprogram node, source blocks) of every function."""
    symbol = node = None
    blocks: list[_Raw] = []
    for line in ll.splitlines(keepends=True):
        defined = _DEFINE.match(line)
        if defined:
            symbol = defined.group(2)
            found = _DBG.search(line)
            node = found.group(1) if found else None
            blocks = []
        elif symbol is None:
            continue
        elif line.startswith("}"):
            yield symbol, node, blocks
            symbol = None
        else:
            label = _LABEL.match(line)
            if label:
                if _SITE.match(label.group(1)):
                    blocks.append(_Raw(label.group(1)))
            elif blocks:
                blocks[-1].body.append(line)


def blocks(ll: str, prefixes: list[str]) -> list[Block]:
    """Every `bb_N` of our functions, placed in the source.

    A block is `compiler` when it only traps on a check the compiler inserted or only drops moved
    values. `from_` lists the blocks whose conditional jump reaches it: those make it a branch.
    """
    meta = _Metadata(ll)
    result: list[Block] = []
    for symbol, subprogram, raw in _functions(ll):
        if not _ours(symbol, prefixes):
            continue
        if subprogram is None:
            raise BlockError(f"{symbol}: no debug information; build with --symbols")
        function = meta.field(subprogram, "name")
        function_line = int(meta.field(subprogram, "line") or 0)
        file = meta.path(meta.field(subprogram, "file"))
        by_label = {b.label: b for b in raw}
        predecessors: dict[str, set[str]] = {}
        for block in raw:
            targets = [t for _, found in block.conditionals for t in found]
            for target in targets + ([block.jump] if block.jump else []):
                predecessors.setdefault(target, set()).add(block.label)

        def locations(block: _Raw) -> list[tuple[str, int, int]]:
            found = (meta.location(m.group(1)) for m in map(_DBG.search, block.body) if m)
            return [x for x in found if x]

        def forwards(block: _Raw) -> bool:
            """Only jumps on: nothing in it has a source position, or it only drops moved values."""
            return block.jump is not None and (block.cleans_up or not locations(block))

        def arm(label: str) -> _Raw:
            """The block that holds the code of the arm a conditional jump enters at `label`."""
            block = by_label[label]
            while forwards(block) and predecessors.get(block.jump) == {block.label}:
                block = by_label[block.jump]
            return block

        def destination(label: str) -> str:
            block = by_label[label]
            seen = set()
            while forwards(block) and block.label not in seen:
                seen.add(block.label)
                block = by_label[block.jump]
            return block.label

        sources: dict[str, list[str]] = {}
        jumps: dict[str, tuple[str, int, int]] = {}
        for block in raw:
            for instruction, targets in block.conditionals:
                found = _DBG.search(instruction)
                here = meta.location(found.group(1)) if found else None
                if here is None:
                    continue
                # Arms that all lead to one place without doing anything are drop-flag tests; a
                # comparison of generic values is lowered through `std.Ord` into jumps that all
                # carry the operator's own position. Neither is a decision in our source.
                if len(targets) > 1 and len({destination(t) for t in targets}) == 1:
                    continue
                if "@blood$std.Ord_for_" in "".join(block.body) and all(
                        locations(arm(t))[:1] == [here] for t in targets):
                    continue
                for target in targets:
                    jumps.setdefault(target, here)
                    sources.setdefault(target, []).append(f"{symbol}:{block.label}")

        for block in raw:
            site = f"{symbol}:{block.label}"
            entered = block.label in sources
            found = locations(arm(block.label) if entered else block)
            compiler = block.only_traps or (block.cleans_up and not entered)
            if not found:
                # An arm with no code of its own, such as a missing `else` or a lone `continue`,
                # is reported where the decision is taken.
                if entered and not compiler:
                    found = [jumps[block.label]]
                elif not compiler and block.body and locations(block):
                    raise BlockError(f"{function} {block.label}: no source position")
                else:
                    compiler = True
            _, line, column = found[0] if found else (file, 0, 0)
            result.append(Block(
                site=site, file=file, line=line, column=column,
                kind="compiler" if compiler else "source",
                from_=sources.get(block.label, []),
                function=function, function_line=function_line,
                lines=[] if compiler else sorted({x[1] for x in locations(block)})))
    return result


def main() -> None:
    """The `clang` that Blood calls: instrument the `.ll` inputs of a compile, then run clang."""
    compiler = os.environ.get("BCOV_CLANG", "/usr/bin/clang")
    args = sys.argv[1:]
    if "-c" in args and "-###" not in args:
        prefixes = os.environ["BCOV_PREFIXES"].split(",")
        work = Path(os.environ["BCOV_LL"])
        (work / "instrumented").mkdir(parents=True, exist_ok=True)
        for i, arg in enumerate(args):
            if not arg.endswith(".ll"):
                continue
            text = Path(arg).read_text(encoding="utf-8")
            changed = instrument(text, prefixes, os.environ["BCOV_HITS"])
            if changed is text:
                continue
            name = hashlib.sha1(text.encode()).hexdigest() + ".ll"
            (work / name).write_text(text, encoding="utf-8")
            (work / "instrumented" / name).write_text(changed, encoding="utf-8")
            args[i] = str(work / "instrumented" / name)
    os.execv(compiler, [compiler, *args])
