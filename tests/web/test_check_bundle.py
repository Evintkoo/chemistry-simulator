import gzip
import json
import subprocess
from pathlib import Path

import pytest

import check_bundle

ROOT = Path(__file__).resolve().parents[2]


def write_dist(dist, files, manifest, modules):
    (dist / ".vite").mkdir(parents=True)
    for name, content in files.items():
        (dist / name).write_bytes(content)
    (dist / ".vite" / "manifest.json").write_text(json.dumps(manifest))
    if modules is not None:
        (dist / ".vite" / "chunk-modules.json").write_text(json.dumps(modules))


FILES = {"a.js": b"a" * 500, "b.js": b"console.log(1)", "lazy.js": b"z" * 900}
MANIFEST = {
    "index.html": {"file": "a.js", "isEntry": True, "imports": ["_b.js"], "dynamicImports": ["lazy.ts"]},
    "_b.js": {"file": "b.js"},
    "lazy.ts": {"file": "lazy.js"},
}
MODULES = {"a.js": ["/r/src/main.tsx"], "b.js": ["/r/node_modules/react/index.js"], "lazy.js": []}
SIZE = sum(len(gzip.compress(FILES[n], compresslevel=6, mtime=0)) for n in ("a.js", "b.js"))


def run(dist, limit):
    return check_bundle.main(["--dist", str(dist), "--limit", str(limit)])


def test_limit_counts_static_imports_only(tmp_path):
    write_dist(tmp_path, FILES, MANIFEST, MODULES)
    assert run(tmp_path, SIZE) == 0
    assert run(tmp_path, SIZE - 1) == 1


def test_missing_module_list_fails(tmp_path):
    write_dist(tmp_path, FILES, MANIFEST, None)
    assert run(tmp_path, 10**6) == 1


def test_forbidden_package_in_initial_chunk_fails(tmp_path, capsys):
    modules = {**MODULES, "b.js": ["/r/node_modules/.pnpm/zrender@6/node_modules/zrender/lib/core.js"]}
    write_dist(tmp_path, FILES, MANIFEST, modules)
    assert run(tmp_path, 10**6) == 1
    assert "zrender" in capsys.readouterr().err


@pytest.mark.heavy
@pytest.mark.parametrize(
    "source,expected",
    [
        ('import * as t from "three";\nconsole.log(t.Vector3);\n', 1),
        ('import * as e from "echarts/core";\nconsole.log(e.init);\n', 1),
        ('import("three").then((t) => console.log(t.Vector3));\n', 0),
    ],
)
def test_real_build(source, expected):
    web = ROOT / "apps" / "web"
    import tempfile

    with tempfile.TemporaryDirectory(dir=web, prefix="probe-") as name:
        fixture = Path(name)
        (fixture / "index.html").write_text('<!doctype html><script type="module" src="./entry.js"></script>')
        (fixture / "entry.js").write_text(source)
        plugin = web / "src" / "build" / "chunkModules.ts"
        (fixture / "vite.config.ts").write_text(
            f'import {{ chunkModules }} from "{plugin}";\n'
            "export default { plugins: [chunkModules()], build: { manifest: true } };\n"
        )
        subprocess.run(
            ["pnpm", "--filter", "web", "exec", "vite", "build", str(fixture), "-c", str(fixture / "vite.config.ts")],
            cwd=ROOT,
            check=True,
            timeout=120,
        )
        assert run(fixture / "dist", 10**7) == expected
