"""check_ownership.py against the real program table, in real git repositories."""
from __future__ import annotations

import sys
import shutil
import subprocess
from pathlib import Path

import pytest

import check_ownership
from check_ownership import main, owner

REPO = Path(__file__).resolve().parents[2]


def git(root: Path, *args: str) -> None:
    identity = ["-c", "user.name=test", "-c", "user.email=test@localhost",
                "-c", "commit.gpgsign=false"]
    subprocess.run(["git", *identity, *args], cwd=root, check=True, capture_output=True)


def write(root: Path, path: str, text: str = "x\n") -> None:
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(text, encoding="utf-8")


def commit(root: Path, *paths: str) -> None:
    for path in paths:
        write(root, path)
    git(root, "add", "-A")
    git(root, "commit", "-q", "--allow-empty", "-m", "change")


@pytest.fixture
def repo(tmp_path):
    """`main` holds the program plan; the work tree is on branch plan/02."""
    git(tmp_path, "init", "-q", "-b", "main")
    (tmp_path / check_ownership.PROGRAM).parent.mkdir(parents=True)
    shutil.copy(REPO / check_ownership.PROGRAM, tmp_path / check_ownership.PROGRAM)
    commit(tmp_path)
    git(tmp_path, "switch", "-q", "-c", "plan/02")
    return tmp_path


def test_foreign_path_fails(repo, capsys):
    commit(repo, "apps/api/src/x.ts", "apps/bmat-cli/src/run.blood")
    assert main([], root=repo) == 1
    err = capsys.readouterr().err
    assert "plan 02 may not touch apps/api/src/x.ts (owned by plan 04)" in err
    assert "run.blood" not in err


def test_own_paths_pass(repo):
    commit(repo, "apps/bmat-cli/src/run.blood")
    write(repo, "tools/mat_new.py")
    assert main([], root=repo) == 0


def test_untracked_foreign_file_fails(repo, capsys):
    write(repo, "apps/api/src/x.ts")
    assert main([], root=repo) == 1
    assert "apps/api/src/x.ts" in capsys.readouterr().err


def test_uncommitted_edit_of_a_foreign_file_fails(repo):
    git(repo, "switch", "-q", "main")
    commit(repo, "apps/api/src/x.ts")
    git(repo, "switch", "-q", "plan/02")
    git(repo, "merge", "-q", "main")
    assert main([], root=repo) == 0
    write(repo, "apps/api/src/x.ts", "changed\n")
    assert main([], root=repo) == 1


@pytest.mark.parametrize("path, owners", [
    ("apps/api/src/x.ts", {"04"}),
    ("tools/tests/test_heavy.py", {"01"}),
    ("tools/tests/test_check_tests.py", {"10"}),
    ("tools/tests/test_mat_common.py", {"02"}),
    ("tests/release/unit/test_heavy.py", {"01"}),
    ("tests/release/unit/test_compose.py", {"09"}),
])
def test_tool_test_follows_tool(path, owners):
    assert owner(path) == owners


def test_migrations_0101_is_04():
    assert owner("database/migrations/0101_runs.sql") == {"04"}
    assert owner("database/migrations/0200_release.sql") == {"09"}
    assert owner("database/migrations/0301_other.sql") == set()


def test_plan06_may_edit_apps_api_src():
    assert main(["--plan", "06", "--files", "apps/api/src/x.ts"]) == 0
    assert main(["--plan", "06", "--files", "packages/contracts/src/api.ts"]) == 1
    assert main(["--plan", "06", "--files", "apps/api/package.json"]) == 1
    assert main(["--plan", "06", "--files", "specs/requirements/04.yaml"]) == 1
    assert owner("apps/api/src/x.ts") == {"04"}


def test_star_does_not_cross_slash():
    assert owner("fixtures/analytic/x/y.json") == set()
    assert owner("fixtures/analytic/y.json") == {"01"}


@pytest.mark.parametrize("path, owners", [
    ("apps/web/src/app/router.ts", {"05"}),
    ("apps/web/src/editions/materials/x.tsx", {"07"}),
    ("apps/web/src/editions/quantum/x.tsx", {"08"}),
    ("docs/specs/a.md", {"09"}),
    ("docs/user/materials/a.md", {"07"}),
    ("docs/user/quantum/a.md", {"08"}),
])
def test_except_clauses(path, owners):
    assert owner(path) == owners


def test_shared_fixture_glob():
    assert owner("fixtures/analytic/student_t.json") == {"01"}
    assert owner("fixtures/analytic/materials/lj.json") == {"02"}
    assert owner("fixtures/reference/quantum/boys.json") == {"03"}


def test_scaffold_files():
    assert owner("apps/api/package.json") == {"01"}
    assert owner("packages/materials-engine/package.blood") == {"01"}
    assert owner("packages/ui/src/index.ts") == {"01", "05"}
    assert owner("apps/bmat-cli/src/cli.blood") == {"01", "02"}
    assert owner("packages/domain-core/src/base/result.ts") == {"01"}
    assert owner("packages/domain-core/src/structure/parse.ts") == {"04"}
    assert owner("packages/domain-core/package.json") == {"01"}
    assert owner("deno.lock") == {"01"}


def test_adr_by_plan():
    assert owner("architecture/adr/02-neighbors.md") == {"02"}
    assert owner("architecture/adr/0001-probe-report.md") == {"01"}
    assert owner("release/evidence/04/logs/a.txt") == {"04"}
    assert owner("specs/requirements/07.yaml") == {"07"}


def test_attempt_file_owned():
    assert owner("packages/domain-core/src/attempt.ts") == {"04"}
    assert owner("packages/domain-core/src/attempt.test.ts") == {"04"}
    assert owner("packages/domain-core/src/attempts.ts") == set()


def test_quality_tools_are_10s():
    assert owner("tools/check_tests.py") == {"10"}
    assert owner("tools/check_mirror.py") == {"01"}
    assert owner("tools/bcov/report.py") == {"10"}


def test_coverage_yaml_by_plan():
    assert owner("specs/coverage/03.yaml") == {"03"}
    assert owner("specs/coverage/10.yaml") == {"10"}


def test_own_plan_file():
    assert owner("docs/superpowers/plans/2026-12-30-02-materials-engine.md") == {"02"}
    assert owner("docs/superpowers/plans/2026-12-30-00-program.md") == {"09"}


def test_unowned_path_fails(capsys):
    assert main(["--plan", "01", "--files", "stray.txt"]) == 1
    assert "stray.txt (no owner)" in capsys.readouterr().err


def test_owner_option_prints_the_table_plan(capsys):
    assert main(["--owner", "apps/api/src/x.ts"]) == 0
    assert capsys.readouterr().out == "04\n"
    assert main(["--owner", "stray.txt"]) == 1


def test_every_table_row_parsed():
    rows = check_ownership.table()
    assert sorted(rows) == [f"{n:02d}" for n in range(1, 11)]
    assert all(owned for owned, _ in rows.values())


def test_plan10_foreign_path_needs_wave3(repo):
    def run(path: str) -> int:
        return main(["--plan", "10", "--files", path], root=repo)

    def on_main(*paths: str) -> None:
        git(repo, "switch", "-q", "main")
        commit(repo, *paths)
        git(repo, "switch", "-q", "plan/02")
        git(repo, "merge", "-q", "main")

    # Part A: plan 01's paths only, while no wave-1 plan is merged.
    assert run("tools/tests/test_heavy.py") == 0
    assert run("apps/api/src/x.ts") == 1
    on_main("specs/requirements/02.yaml")
    assert run("tools/tests/test_heavy.py") == 1
    assert run("tools/cov_gate.py") == 0
    # Part B: anything, once both 07 and 08 are in the merge base.
    on_main("specs/requirements/07.yaml")
    assert run("apps/api/src/x.ts") == 1
    on_main("specs/requirements/08.yaml")
    assert run("apps/api/src/x.ts") == 0


def test_not_a_plan_branch_exits_0(repo, capsys):
    git(repo, "switch", "-q", "-c", "feature")
    write(repo, "stray.txt")
    assert main([], root=repo) == 0
    assert "not a plan branch" in capsys.readouterr().out


def test_a_program_table_with_missing_plans_is_an_error(tmp_path):
    write(tmp_path, str(check_ownership.PROGRAM),
          "**File ownership.**\n\n| 01 | `a/` |\n\n**Sharing\n")
    with pytest.raises(ValueError, match="has rows"):
        check_ownership.table(tmp_path)


def test_the_script_without_arguments_is_a_usage_error():
    script = REPO / "tools" / "check_ownership.py"
    done = subprocess.run([sys.executable, str(script), "--nothing"], capture_output=True, check=False)
    assert done.returncode == 2
