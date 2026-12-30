import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import instrument  # noqa: E402

OURS = "blood$demo_demo.f$aa"
THEIRS = "blood$std.g$bb"
LL = f"""declare i64 @strlen(ptr)
define hidden i64 @{OURS}(i1 %a) !dbg !3 {{
entry_alloca:
  br label %bb_0, !dbg !4
bb_0:
  br i1 %a, label %bb_1, label %bb_2, !dbg !4
bb_1:
  br label %bb_3, !dbg !5
bb_2:
  br label %bb_3
bb_3:
  %p = phi i64 [ 1, %bb_1 ], [ 2, %bb_2 ], !dbg !6
  ret i64 %p, !dbg !6
}}
define hidden void @{THEIRS}() {{
entry_alloca:
  br label %bb_0
bb_0:
  ret void
}}
!1 = !DIFile(filename: "src/demo.blood", directory: "/tree")
!3 = distinct !DISubprogram(name: "demo.f", file: !1, line: 3)
!4 = !DILocation(line: 4, column: 8, scope: !3)
!5 = !DILocation(line: 5, column: 9, scope: !3)
!6 = !DILocation(line: 4, column: 5, scope: !3)
"""


def test_recorder_calls_only_in_our_blocks():
    out = instrument.instrument(LL, ["demo"], "/h")
    ours, theirs = out.split(f"@{THEIRS}")
    lines = ours.splitlines()
    called = [lines[i - 1] for i, x in enumerate(lines) if "call void @bcov_hit" in x]
    # After the label, or after its phi nodes; never in entry_alloca.
    assert [c.strip().split(" =")[0] for c in called] == ["bb_0:", "bb_1:", "bb_2:", "%p"]
    assert "call void @bcov_hit" not in theirs.split("define private void @bcov_hit")[0]


def test_text_is_otherwise_unchanged_and_declarations_not_repeated():
    out = instrument.instrument(LL, ["demo"], "/h")
    kept = [x for x in out.splitlines(keepends=True) if "call void @bcov_hit" not in x]
    assert "".join(kept).startswith(LL)
    assert out.count("declare i64 @strlen(ptr)") == 1
    assert out.count("declare i32 @close(i32)") == 1


def test_module_without_our_functions_is_untouched():
    assert instrument.instrument(LL, ["other"], "/h") is LL


def test_path_with_quote_is_escaped():
    assert 'c"/a\\22b\\00"' in instrument.instrument(LL, ["demo"], '/a"b')


def test_blocks_place_arms_and_branches():
    found = {b.site.rsplit(":", 1)[1]: b for b in instrument.blocks(LL, ["demo"])}
    assert (found["bb_1"].line, found["bb_1"].column) == (5, 9)
    # The empty arm has no position of its own and is reported at the decision.
    assert (found["bb_2"].line, found["bb_2"].column, found["bb_2"].kind) == (4, 8, "source")
    assert [b for b in found if found[b].from_] == ["bb_1", "bb_2"]
    assert found["bb_1"].file == "/tree/src/demo.blood"


def test_block_without_file_exits_1():
    with pytest.raises(instrument.BlockError, match=r"demo\.f"):
        instrument.blocks(LL.replace(") !dbg !3 {", ") {"), ["demo"])
