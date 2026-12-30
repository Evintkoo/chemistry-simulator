"""check_boundaries.py: the real dependency-cruiser and root config on a small temporary tree."""
from __future__ import annotations

import sys
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

import check_boundaries

REPO = Path(__file__).resolve().parents[2]
EDITIONS = "apps/web/src/editions"


def imports(*targets: str) -> str:
    return "".join(f'import "{target}";\n' for target in targets)


# rule name -> (importing file, imported file)
BAD = {
    "domain-core-boundary": ("packages/domain-core/src/base/a.ts", "apps/api/src/b.ts"),
    "domain-core-no-libraries": ("packages/domain-core/src/base/a.ts", "node_modules:fast-check"),
    "contracts-standalone": ("packages/contracts/src/a.ts", "packages/domain-core/src/base/b.ts"),
    "design-tokens-standalone": ("packages/design-tokens/src/a.ts", "packages/contracts/src/b.ts"),
    "ui-boundary": ("packages/ui/src/a.ts", "packages/web-client/src/b.ts"),
    "ui-imports-types-only": ("packages/ui/src/a.ts", "packages/contracts/src/b.ts"),
    "ui-science-boundary": ("packages/ui-science/src/a.ts", "packages/web-client/src/b.ts"),
    "ui-science-imports-types-only": (
        "packages/ui-science/src/a.ts", "packages/domain-core/src/base/b.ts"),
    "web-client-boundary": ("packages/web-client/src/a.ts", "packages/ui/src/b.ts"),
    "no-edition-outside-editions": ("apps/web/src/app/a.ts", f"{EDITIONS}/materials/b.ts"),
    "atoms-are-lowest": ("packages/ui/src/atoms/a.ts", "packages/ui/src/molecules/b.ts"),
    "molecules-below-organisms": ("packages/ui/src/molecules/a.ts",
                                  "packages/ui/src/organisms/b.ts"),
    "organisms-below-templates": ("packages/ui/src/organisms/a.ts",
                                  "packages/ui/src/templates/b.ts"),
    "materials-not-quantum": (f"{EDITIONS}/materials/a.ts", f"{EDITIONS}/quantum/b.ts"),
    "quantum-not-materials": (f"{EDITIONS}/quantum/a.ts", f"{EDITIONS}/materials/b.ts"),
    "packages-not-apps": ("packages/web-client/src/a.ts", "apps/web/src/b.ts"),
    "web-not-server-kit": ("apps/web/src/a.ts", "packages/server-kit/src/b.ts"),
}


@pytest.fixture
def tree(tmp_path):
    for name in (".dependency-cruiser.cjs", "tsconfig.base.json"):
        shutil.copy(REPO / name, tmp_path / name)
    (tmp_path / "package.json").write_text('{"name":"copy","private":true}', encoding="utf-8")
    # The real packages are linked in; pnpm must only run the tool, never check or "repair"
    # them, or it would write this temporary project into the checkout's node_modules.
    (tmp_path / "pnpm-workspace.yaml").write_text("verifyDepsBeforeRun: false\n",
                                                  encoding="utf-8")
    (tmp_path / "node_modules").symlink_to(REPO / "node_modules")
    (tmp_path / "apps").mkdir()
    (tmp_path / "packages").mkdir()
    return tmp_path


def write(root: Path, path: str, text: str) -> None:
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(text, encoding="utf-8")


def link(root: Path, source: str, target: str, statement: str = 'import "{}";\n') -> None:
    if target.startswith("node_modules:"):
        specifier = target.split(":", 1)[1]
    else:
        write(root, target, "export type T = number;\n")
        specifier = os.path.relpath(root / target, (root / source).parent)
    write(root, source, statement.format(specifier))


def test_every_rule_has_a_case():
    script = ("process.stdout.write(JSON.stringify("
              "require('./.dependency-cruiser.cjs').forbidden.map((r) => r.name)))")
    names = json.loads(subprocess.run(["node", "-e", script], cwd=REPO, check=True,
                                      capture_output=True, encoding="utf-8").stdout)
    assert sorted(names) == sorted(BAD)


@pytest.mark.parametrize("rule", sorted(BAD))
def test_each_rule_fires(tree, rule, capfd):
    link(tree, *BAD[rule])
    assert check_boundaries.main([str(tree)]) != 0
    out = capfd.readouterr().out
    assert rule in out, out


def test_allowed_type_import_passes(tree, capfd):
    link(tree, "packages/ui/src/a.ts", "packages/contracts/src/b.ts",
         'import type {{ T }} from "{}";\nexport type U = T;\n')
    assert check_boundaries.main([str(tree)]) == 0, capfd.readouterr().out


def test_as_a_script_it_refuses_a_second_argument():
    done = subprocess.run([sys.executable, str(REPO / "tools" / "check_boundaries.py"), "a", "b"],
                          capture_output=True, text=True, check=False)
    assert done.returncode == 2
    assert "usage" in done.stderr
