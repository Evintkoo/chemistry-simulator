"""The t table regenerates byte for byte and agrees with the closed form at one degree of freedom."""
from __future__ import annotations

import json
import math
from pathlib import Path

import gen_t_table

REPO = Path(__file__).resolve().parents[2]


def test_regeneration_is_identical(tmp_path: Path) -> None:
    assert gen_t_table.main(["--out", str(tmp_path)]) == 0
    names = list(gen_t_table.render())
    assert len(names) == 3
    for name in names:
        assert (tmp_path / name).read_bytes() == (REPO / name).read_bytes(), name


def test_df_1_is_the_cauchy_quantile() -> None:
    values = json.loads((REPO / "fixtures/analytic/student_t.json").read_text(encoding="utf-8"))["t975"]
    assert len(values) == 30
    assert math.isclose(values[0], math.tan(0.475 * math.pi), rel_tol=1e-12)
