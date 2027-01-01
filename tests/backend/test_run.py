"""tests/backend/run.py: what it selects and starts, and (with Docker) that failures and coverage come back."""
import importlib.util
import os
import secrets
import shutil
import socket
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("backend_run", REPO / "tests" / "backend" / "run.py")
run = importlib.util.module_from_spec(spec)
spec.loader.exec_module(run)


def put(root: Path, path: str, text: str = "") -> None:
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(text, encoding="utf-8")


def test_no_files_selects_every_backend_test(tmp_path):
    for path in ["packages/server-kit/src/a_test.ts", "apps/api/src/routes/b_test.ts",
                 "apps/scheduler/src/c_test.ts", "tests/backend/api_load_test.ts",
                 "apps/api/node_modules/x/d_test.ts", "apps/web/src/e_test.ts",
                 "apps/api/src/helper.ts"]:
        put(tmp_path, path)
    every = ["apps/api/src/routes/b_test.ts", "apps/scheduler/src/c_test.ts",
             "packages/server-kit/src/a_test.ts", "tests/backend/api_load_test.ts"]
    assert run.select_tests(tmp_path, [], False) == every
    assert run.select_tests(tmp_path, [], True) == every[:3]
    assert run.select_tests(tmp_path, ["apps/api/src/routes/b_test.ts"], False) == [every[0]]


def test_database_url_points_at_the_stack():
    url = "postgres://bstudio:secret@127.0.0.1:55404/bstudio"
    assert run.container_url(url) == "postgres://bstudio:secret@postgres:5432/bstudio"


def test_lcov_paths_are_repository_relative():
    text = "SF:/repo/apps/api/src/app.ts\nSF:file:///repo/packages/x.ts\nend_of_record\n"
    assert run.relative_lcov(text) == "SF:apps/api/src/app.ts\nSF:packages/x.ts\nend_of_record\n"


def test_container_is_read_only_on_the_stack_network(tmp_path):
    command = run.docker_run("bstudio-04", tmp_path, {"A": "1"}, None, ["deno", "test"])
    assert command[:3] == ["docker", "run", "--rm"]
    assert command[-3:] == ["bstudio-04-backend-test", "deno", "test"]
    joined = " ".join(command)
    for part in ["--user 0:1000", "--read-only", "--network bstudio-04_default",
                 f"-v {tmp_path}:/repo:ro", "-e A=1", "--tmpfs /small:size=1m"]:
        assert part in joined
    assert "/coverage" not in joined


def test_the_seed_of_a_crash_run_reaches_the_container():
    assert run.passed_through({"CRASH_SEED": "63907", "HOME": "/h"}) == {"CRASH_SEED": "63907"}
    assert run.passed_through({"HOME": "/h"}) == {}


def test_target_follows_the_machine():
    assert run.linux_target("arm64") == "linux-arm64"
    assert run.linux_target("x86_64") == "linux-amd64"


def test_name_needs_a_port():
    with pytest.raises(SystemExit) as stop:
        run.main(["test", "--name", "x"])
    assert stop.value.code == 2


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.mark.heavy
def test_a_failure_exits_non_zero_and_coverage_sees_spawned_processes(tmp_path):
    for path in ["tools/devstack.py", "infrastructure/dev.compose.yaml", "architecture/versions.json",
                 "tests/backend/run.py", "tests/backend/engine.Dockerfile"]:
        put(tmp_path, path)
        shutil.copy(REPO / path, tmp_path / path)
    put(tmp_path, "deno.json", "{}")
    put(tmp_path, "apps/api/src/child.ts", "console.log('child ran');\n")
    put(tmp_path, "apps/api/src/spawn_test.ts", """\
Deno.test("runs a child", async () => {
  const path = new URL("./child.ts", import.meta.url).pathname;
  const out = await new Deno.Command(Deno.execPath(), { args: ["run", "--no-lock", path] }).output();
  if (!out.success) throw new Error("child failed");
});
""")
    name = f"bstudio-test-{os.getpid()}-{secrets.token_hex(3)}"
    stack = ["--name", name, "--pg-port", str(free_port())]
    runner = [sys.executable, str(tmp_path / "tests/backend/run.py"), "test", *stack]
    try:
        coverage = tmp_path / "coverage"
        assert subprocess.run([*runner, "--coverage", str(coverage)]).returncode == 0
        assert "SF:apps/api/src/child.ts" in (coverage / "lcov.info").read_text(encoding="utf-8")
        put(tmp_path, "apps/api/src/planted_test.ts",
            'Deno.test("planted", () => { throw new Error("planted"); });\n')
        assert subprocess.run(runner).returncode != 0
        # A run leaves no image behind: every stack of another name would add one to the disk.
        image = subprocess.run(["docker", "image", "inspect", f"{name}-backend-test"], capture_output=True)
        assert image.returncode != 0
    finally:
        subprocess.run([sys.executable, str(tmp_path / "tools/devstack.py"), "--plan", "04", *stack,
                        "reset"])
