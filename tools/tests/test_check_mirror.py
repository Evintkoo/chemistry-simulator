"""check_mirror.py on small real trees."""
from __future__ import annotations

import sys
import subprocess
from pathlib import Path

import check_mirror

EXEMPT = [
    "packages/ui/src/index.ts",
    "packages/domain-core/src/base/brands.ts",
    "apps/web/src/app/main.ts",
    "apps/web/src/app/main.tsx",
    "packages/blood-core/src/doc.blood",
    "packages/blood-core/package.blood",
    "apps/bmat-cli/src/build_info.blood",
    "packages/ui/src/atoms/Button.stories.tsx",
    "packages/ui-science/src/field.worker.ts",
    "packages/contracts/vitest.config.ts",
    "packages/contracts/generated/api.ts",
    "packages/blood-core/testdata/sample.blood",
]


def tree(root: Path, *paths: str) -> Path:
    for path in paths:
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        (root / path).write_text("", encoding="utf-8")
    return root


def test_missing_test_reported(tmp_path, capsys):
    tree(tmp_path, "packages/ui/src/a.tsx", "packages/ui/src/b.ts", "packages/ui/src/b.test.ts",
         "tools/x.py")
    assert check_mirror.main([str(tmp_path)]) == 1
    assert capsys.readouterr().out.splitlines() == [
        "check_mirror: packages/ui/src/a.tsx has no test (packages/ui/src/a.test.tsx)",
        "check_mirror: tools/x.py has no test (tools/tests/test_x.py)",
    ]


def test_every_source_with_a_test_passes(tmp_path):
    tree(tmp_path, "packages/ui/src/a.tsx", "packages/ui/src/a.test.tsx",
         "apps/scheduler/src/run.ts", "apps/scheduler/src/run_test.ts",
         "tools/x.py", "tests/release/unit/test_x.py",
         "tools/bcov/report.py", "tools/bcov/tests/test_report.py")
    assert check_mirror.main([str(tmp_path)]) == 0


def test_test_without_source_allowed(tmp_path):
    tree(tmp_path, "packages/ui/src/extra.test.ts", "packages/blood-core/src/extra_tests.blood",
         "tools/tests/test_extra.py")
    assert check_mirror.main([str(tmp_path)]) == 0


def test_api_requires_underscore_test(tmp_path):
    tree(tmp_path, "apps/api/src/routes.ts", "apps/api/src/routes.test.ts",
         "packages/server-kit/src/db.ts", "apps/blood-probe/host/run_probe.ts")
    assert check_mirror.missing_tests(tmp_path) == [
        ("apps/api/src/routes.ts", "apps/api/src/routes_test.ts"),
        ("apps/blood-probe/host/run_probe.ts", "apps/blood-probe/host/run_probe_test.ts"),
        ("packages/server-kit/src/db.ts", "packages/server-kit/src/db_test.ts"),
    ]


def test_blood_source_needs_tests_file(tmp_path):
    tree(tmp_path, "packages/blood-core/src/sums.blood")
    assert check_mirror.missing_tests(tmp_path) == [
        ("packages/blood-core/src/sums.blood", "packages/blood-core/src/sums_tests.blood")]
    tree(tmp_path, "packages/blood-core/src/sums_tests.blood")
    assert check_mirror.missing_tests(tmp_path) == []


def test_exempts_pass(tmp_path):
    tree(tmp_path, *EXEMPT)
    assert check_mirror.missing_tests(tmp_path) == []


def test_installed_and_hidden_folders_are_not_sources(tmp_path):
    tree(tmp_path, "packages/ui/node_modules/lib/x.ts", "apps/web/dist/x.ts",
         "apps/web/.storybook/preview.tsx")
    assert check_mirror.missing_tests(tmp_path) == []


def test_ts_source_may_have_a_browser_test(tmp_path):
    tree(tmp_path, "packages/ui-science/src/meshClient.ts", "packages/ui-science/src/meshClient.test.tsx")
    assert check_mirror.missing_tests(tmp_path) == []


def test_a_file_of_types_needs_no_test(tmp_path):
    tree(tmp_path, "packages/ui/src/types.ts", "packages/ui/src/code.ts")
    (tmp_path / "packages/ui/src/types.ts").write_text(
        'import type { A } from "./a.ts";\nexport type T = { a: A; b: string };\n'
        "export interface U {\n  c: T;\n}\n")
    (tmp_path / "packages/ui/src/code.ts").write_text("export type T = string;\nexport const one = 1;\n")
    assert [source for source, _ in check_mirror.missing_tests(tmp_path)] == ["packages/ui/src/code.ts"]


def test_files_of_other_kinds_and_places_need_no_test(tmp_path):
    tree(tmp_path, "tools/x.ts", "packages/ui/src/data.json", "apps/api/notes.md")
    assert check_mirror.missing_tests(tmp_path) == []


def test_the_script_takes_at_most_one_root(tmp_path):
    script = Path(__file__).resolve().parents[1] / "check_mirror.py"
    run = lambda *args: subprocess.run([sys.executable, str(script), *args],
                                       capture_output=True, text=True, check=False)
    assert run(str(tmp_path), "b").returncode == 2
    assert run(str(tree(tmp_path, "packages/ui/src/a.tsx"))).returncode == 1
