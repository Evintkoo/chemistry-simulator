"""build.py: the pure decisions, --info-only in a real git repository, and (heavy) Linux builds."""
from __future__ import annotations

import hashlib
import json
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

import build

REPO = Path(__file__).resolve().parents[2]
CPUINFO = {entry["name"]: entry for entry in json.loads(
    (REPO / "fixtures" / "analytic" / "cpuinfo.json").read_text(encoding="utf-8"))}
NAMESPACES = {
    "apps/bmat-cli": "app.bmat.build",
    "apps/bqchem-cli": "app.bqchem.build",
    "apps/blood-probe": "probe.build",
}


def git(root: Path, *args: str) -> str:
    identity = ["-c", "user.name=test", "-c", "user.email=test@localhost",
                "-c", "commit.gpgsign=false"]
    return subprocess.run(["git", *identity, *args], cwd=root, check=True, capture_output=True,
                          encoding="utf-8").stdout.strip()


@pytest.fixture
def repo(tmp_path):
    """A real repository with the three app source folders and one commit."""
    for directory in NAMESPACES:
        (tmp_path / directory / "src").mkdir(parents=True)
    (tmp_path / ".gitignore").write_text("build_info.blood\n", encoding="utf-8")
    git(tmp_path, "init", "-q")
    git(tmp_path, "add", ".gitignore")
    git(tmp_path, "commit", "-q", "-m", "start")
    return tmp_path


def info(root: Path, directory: str) -> str:
    return (root / directory / "src" / "build_info.blood").read_text(encoding="utf-8")


def git_line(root: Path) -> str:
    return re.search(r'^pub const GIT: str = "(.*)"$', info(root, "apps/blood-probe"),
                     re.MULTILINE).group(1)


def test_info_only_writes_all_three_files(repo):
    assert build.main(["--info-only", "--target", "linux-arm64"], root=repo) == 0
    head = git(repo, "rev-parse", "HEAD")
    for directory, namespace in NAMESPACES.items():
        assert info(repo, directory) == (
            f'namespace {namespace}\n\npub const GIT: str = "{head}"\n'
            'pub const TARGET: str = "linux-arm64"\n')
    assert not (repo / "dist").exists()


def test_dirty_tree_marked(repo):
    (repo / "new-file").write_text("x", encoding="utf-8")
    assert build.main(["--info-only"], root=repo) == 0
    assert git_line(repo) == git(repo, "rev-parse", "HEAD") + "-dirty"


def test_clean_tree_has_no_suffix(repo):
    # Twice: the files the first run wrote must not make the second one dirty.
    for _ in range(2):
        assert build.main(["--info-only"], root=repo) == 0
        assert git_line(repo) == git(repo, "rev-parse", "HEAD")


def test_git_argument_used_verbatim(repo):
    assert build.main(["--info-only", "--git", "v9-from-the-host"], root=repo) == 0
    assert git_line(repo) == "v9-from-the-host"


def test_one_name_still_writes_every_file(repo):
    assert build.main(["blood-probe", "--info-only"], root=repo) == 0
    assert (repo / "apps/blood-probe/src/build_info.blood").is_file()
    assert (repo / "apps/bmat-cli/src/build_info.blood").is_file()
    assert (repo / "apps/bqchem-cli/src/build_info.blood").is_file()


@pytest.mark.parametrize("argv", [["nope"], ["--target", "windows-amd64"]])
def test_bad_arguments_exit_2(repo, argv):
    with pytest.raises(SystemExit) as stop:
        build.main([*argv, "--info-only"], root=repo)
    assert stop.value.code == 2


def test_build_env_forces_generic():
    assert build.build_env({"BLOOD_CPU": "native", "A": "1"}) == {"BLOOD_CPU": "generic", "A": "1"}
    assert build.build_env({}) == {"BLOOD_CPU": "generic"}


@pytest.mark.parametrize("system, machine, expected", [
    ("Darwin", "arm64", "macos-arm64"),
    ("Linux", "aarch64", "linux-arm64"),
    ("Linux", "x86_64", "linux-amd64"),
])
def test_host_target(system, machine, expected):
    assert build.host_target(system, machine) == expected


def test_plan_build():
    assert build.plan_build("macos-arm64", "macos-arm64", "abc") == [
        ["blood", "build", "app.bmat.cli.main", "-o", "dist/bin/macos-arm64/bmat", "--release"],
        ["blood", "build", "app.bqchem.cli.main", "-o", "dist/bin/macos-arm64/bqchem",
         "--release"],
        ["blood", "build", "probe.cli.main", "-o", "dist/bin/macos-arm64/blood-probe",
         "--release"],
    ]
    image, run = build.plan_build("macos-arm64", "linux-amd64", "abc-dirty", ["blood-probe"],
                                  root=Path("/src"))
    assert image == ["docker", "build", "--platform", "linux/amd64", "-t",
                     "bstudio-blood-linux-amd64", "-f", "infrastructure/blood-linux.Dockerfile",
                     "infrastructure"]
    assert run == ["docker", "run", "--rm", "--platform", "linux/amd64", "-v", "/src:/repo",
                   "-w", "/repo", "bstudio-blood-linux-amd64", "python3", "tools/build.py",
                   "blood-probe", "--target", "linux-amd64", "--git", "abc-dirty"]


def test_plan_build_in_a_container_on_the_host_of_the_target():
    _, run = build.plan_build("linux-amd64", "linux-amd64", "abc", ["bmat"], root=Path("/src"),
                              container=True, user="1001:118")
    assert run == ["docker", "run", "--rm", "--platform", "linux/amd64", "--user", "1001:118",
                   "-e", "HOME=/tmp", "-v", "/src:/repo", "-w", "/repo",
                   "bstudio-blood-linux-amd64", "python3", "tools/build.py", "bmat",
                   "--target", "linux-amd64", "--git", "abc"]


def test_plan_build_refuses_foreign_macos(capsys):
    with pytest.raises(SystemExit) as stop:
        build.plan_build("linux-arm64", "macos-arm64", "abc")
    assert stop.value.code == 2
    assert "cannot build macos-arm64 on linux-arm64" in capsys.readouterr().err


@pytest.mark.parametrize("name, missing", [
    ("avx2-desktop-i5-4590", []),
    ("pre-2013-intel-i7-2600", ["avx2", "bmi1", "bmi2", "fma", "f16c", "movbe"]),
    ("pentium-g4500-without-avx2", ["avx2", "bmi1", "bmi2", "fma", "f16c"]),
    ("arm64-apple-m4-pro-virtual-machine", []),
])
def test_cpu_supported_table(name, missing):
    entry = CPUINFO[name]
    assert hashlib.sha256(entry["text"].encode("utf-8")).hexdigest() == entry["sha256"]
    assert build.missing_cpu_flags(entry["text"]) == missing
    assert build.cpu_supported(entry["text"]) is (not missing)


def test_every_cpuinfo_text_is_in_the_table():
    assert len(CPUINFO) == 4


def test_old_cpu_stops_build_with_message(repo, tmp_path, capsys):
    cpuinfo = tmp_path / "cpuinfo"
    cpuinfo.write_text(CPUINFO["pentium-g4500-without-avx2"]["text"], encoding="utf-8")
    code = build.main(["--target", "linux-amd64"], root=repo,
                      machine="x86_64", cpuinfo=cpuinfo)
    assert code == 3
    assert ("This processor lacks avx2, bmi1, bmi2, fma, f16c. The Blood compiler needs an "
            "x86-64 processor with AVX2 (Intel from about 2013, AMD from about 2015)."
            ) in capsys.readouterr().err
    assert not (repo / "dist").exists()
    assert not (repo / "apps/blood-probe/src/build_info.blood").exists()


def run_build(root: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, "tools/build.py", *args], cwd=root, check=True,
                          capture_output=True, encoding="utf-8", timeout=1200)


def linux_target() -> str:
    """The Linux target of this processor, built in its image: no host needs an emulator."""
    return "linux-" + build.host_target().split("-")[1]


def build_in_image(root: Path) -> subprocess.CompletedProcess:
    return run_build(root, "blood-probe", "--target", linux_target(), "--container")


@pytest.mark.heavy
def test_linux_target_builds_elf():
    build_in_image(REPO)
    binary = REPO / "dist/bin" / linux_target() / "blood-probe"
    assert binary.read_bytes()[:4] == b"\x7fELF"


@pytest.mark.heavy
def test_printed_sha_equals_hashlib():
    done = build_in_image(REPO)
    binary = REPO / "dist/bin" / linux_target() / "blood-probe"
    digest = hashlib.sha256(binary.read_bytes()).hexdigest()
    assert f"blood-probe sha256:{digest}" in done.stdout.splitlines()


@pytest.mark.heavy
def test_worktree_linux_build_gets_host_git(tmp_path):
    tree = tmp_path / "tree"
    git(REPO, "worktree", "add", "--detach", str(tree), "HEAD")
    try:
        build_in_image(tree)
        assert git_line(tree) == git(tree, "rev-parse", "HEAD")
        assert git(tree, "rev-parse", "HEAD").encode() in (
            tree / "dist/bin" / linux_target() / "blood-probe").read_bytes()
    finally:
        shutil.rmtree(tree, ignore_errors=True)
        git(REPO, "worktree", "prune")


@pytest.mark.heavy
def test_emulated_amd64_processor_is_supported():
    dockerfile = (REPO / build.DOCKERFILE).read_text(encoding="utf-8")
    image = re.search(r"^ARG UBUNTU=(\S+)$", dockerfile, re.MULTILINE).group(1)
    text = subprocess.run(
        ["docker", "run", "--rm", "--platform", "linux/amd64", image, "cat", "/proc/cpuinfo"],
        check=True, capture_output=True, encoding="utf-8", timeout=600).stdout
    assert build.missing_cpu_flags(text) == []
    assert "flags" in text


def small_app(repo: Path, body: str) -> None:
    """A real workspace whose blood-probe is one line, so that the compiler runs in seconds."""
    (repo / "workspace.blood").write_text(
        'Workspace {\n    members: ["apps/blood-probe"]\n    toolchain: "0.0.27"\n}\n',
        encoding="utf-8")
    app = repo / "apps" / "blood-probe"
    (app / "package.blood").write_text(
        'Package {\n    name: "blood-probe"\n    entry: "probe.cli.main"\n    caps: []\n}\n',
        encoding="utf-8")
    (app / "src" / "main.blood").write_text(f"namespace probe.cli\n\n{body}\n", encoding="utf-8")


@pytest.mark.heavy
def test_a_native_build_prints_the_digest_of_the_binary(repo, capsys):
    small_app(repo, "fn main() -> u8 { 0u8 }")
    assert build.main(["blood-probe"], root=repo) == 0
    binary = repo / build.binary_path(build.host_target(), "blood-probe")
    digest = hashlib.sha256(binary.read_bytes()).hexdigest()
    assert f"blood-probe sha256:{digest}" in capsys.readouterr().out


@pytest.mark.heavy
def test_a_failed_compile_stops_the_build(repo, capsys):
    small_app(repo, "fn main() -> u8 { nonsense }")
    assert build.main(["blood-probe"], root=repo) != 0
    assert "exited" in capsys.readouterr().err


def test_a_machine_nothing_is_built_for_is_refused(repo, capsys):
    with pytest.raises(SystemExit) as stop:
        build.main([], root=repo, machine="riscv64")
    assert stop.value.code == 2
    assert "pass --target" in capsys.readouterr().err


def test_the_script_runs():
    done = subprocess.run([sys.executable, build.__file__, "--help"], capture_output=True,
                          encoding="utf-8")
    assert done.returncode == 0 and "--info-only" in done.stdout
