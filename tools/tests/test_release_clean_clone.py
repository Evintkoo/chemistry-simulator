"""The clean-clone harness: its fixed commands and limits, the verdict, and one real dind run."""
from __future__ import annotations

import json

import re
import shlex
import subprocess
import sys

import pytest

import release_clean_clone as clone
import release_sbom

OPTIONS = clone.Options("HEAD", "arm64", "docker@sha256:0")


def good() -> dict:
    return {"ready": True, "oom_kills": 0, "starters": {"md": "succeeded", "h2": "succeeded"}, "forbidden_tools": []}


def documented_commands() -> list[str]:
    text = (clone.REPO / "docs" / "user" / "quickstart.md").read_text(encoding="utf-8")
    block = re.search(r"```sh\n(.*?)```", text, re.DOTALL)
    assert block, "the quickstart has no sh block"
    return [line.strip() for line in block[1].splitlines() if line.strip()]


def test_extra_step_is_not_possible():
    assert clone.USER_STEPS == (
        (("git", "clone", "bundle", "bstudio"), "/root"),
        (("docker", "compose", "up", "-d", "--wait"), "/root/bstudio"),
    )


def test_commands_are_exactly_the_documented_ones():
    clone_step, up_step = (shlex.join(argv) for argv, _ in clone.USER_STEPS)
    assert documented_commands() == [clone_step.replace("bundle", "<url>").replace("'", ""),
                                     "cd bstudio", up_step.replace(" --wait", "")]


def test_dind_is_limited_to_4g_4cpus():
    argv = clone.dind_argv(OPTIONS)
    for flag, value in (("--memory", "4g"), ("--memory-swap", "4g"), ("--cpus", "4")):
        assert argv[argv.index(flag) + 1] == value
    assert "-e" not in clone.inside(OPTIONS, ("true",))
    amd64 = clone.Options("HEAD", "amd64", "docker@sha256:0")
    assert "DOCKER_DEFAULT_PLATFORM=linux/amd64" in clone.inside(amd64, ("true",))


def test_different_digests_are_recorded_not_failed():
    assert clone.reproducible({"bmat": "a"}, {"bmat": "b"}) is False
    assert clone.reproducible({"bmat": "a"}, {"bmat": "a"}) is True
    assert clone.reproducible({}, {}) is False
    assert clone.verdict({**good(), "reproducible": False}) == []


@pytest.mark.parametrize("change", [
    {"ready": False}, {"oom_kills": 1}, {"starters": {"md": "failed", "h2": "succeeded"}},
    {"starters": {}}, {"forbidden_tools": ["python3"]},
])
def test_each_bad_observation_exits_1(change):
    assert clone.verdict(good()) == []
    assert len(clone.verdict({**good(), **change})) == 1


@pytest.mark.heavy
def test_clean_clone_reaches_ready(tmp_path):
    """A tiny real project: the same harness, dind and limits, with a server that answers /health/ready."""
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / "compose.yaml").write_text(
        "services:\n"
        "  app:\n"
        "    image: busybox:1.37\n"
        "    command: [sh, -c, 'mkdir -p /w/health && echo ok > /w/health/ready && httpd -f -p 8080 -h /w']\n"
        "    ports: ['127.0.0.1:8080:8080']\n")
    git = ["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t"]
    for args in (["init", "-q"], ["add", "-A"], ["commit", "-qm", "one"]):
        subprocess.run([*git, *args], check=True)
    options = clone.Options("HEAD", "arm64", release_sbom.tool_image(clone.REPO, "dind"),
                            name="bstudio-09ship-dind-test", repo=repo)
    observed = clone.observe(options, twice=False)
    assert observed["ready"] is True
    assert observed["oom_kills"] == 0
    assert observed["forbidden_tools"] == []


def tiny(tmp_path, command):
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / "compose.yaml").write_text(
        "services:\n  engine:\n    image: busybox:1.37\n"
        f"    command: [sh, -c, '{command}']\n")
    git = ["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t"]
    for args in (["init", "-q"], ["add", "-A"], ["commit", "-qm", "one"]):
        subprocess.run([*git, *args], check=True)
    return repo


def test_a_ref_that_does_not_exist_proves_nothing(tmp_path, capsys):
    repo = tiny(tmp_path, "sleep 1")
    args = ["--ref", "no-such-ref", "--arch", "arm64", "--out", str(tmp_path / "out.json")]
    assert clone.main(args, repo=repo, starters=False) == 1
    assert "release_clean_clone: git -C" in capsys.readouterr().err
    assert not (tmp_path / "out.json").exists()


@pytest.mark.heavy
def test_the_command_records_a_twice_built_stack_that_is_not_ready(tmp_path, capsys):
    repo = tiny(tmp_path, "mkdir -p /opt/workers && echo a > /opt/workers/bmat && echo b > /opt/workers/bqchem "
                "&& sleep 600")
    out = tmp_path / "out" / "clean.json"
    assert clone.main(["--ref", "HEAD", "--arch", "arm64", "--out", str(out), "--twice"], repo=repo) == 1
    seen = json.loads(out.read_text())
    assert seen["reproducible"] is True and seen["ready"] is False and seen["oom_kills"] == 0
    assert set(seen["worker_sha256"]) == {"bmat", "bqchem"}
    # The tiny repository has no starter script, so the pinned Node image fails and that is recorded.
    assert seen["problems"][0] == "ready is not 200" and seen["problems"][1].startswith("starter seed ended exit")
    assert "ready is not 200" in capsys.readouterr().err


@pytest.mark.heavy
def test_starters_that_cannot_run_are_reported(tmp_path):
    options = clone.Options("HEAD", "arm64", release_sbom.tool_image(clone.REPO, "dind"),
                            name="bstudio-09ship-dind-starters", node=release_sbom.tool_image(clone.REPO, "node"))
    # No container of this name runs, so the command itself fails.
    assert clone.starter_states(options)["seed"].startswith("exit ")


def test_a_report_without_a_last_line_of_json_is_no_report():
    assert clone.reproducible({}, {}) is False
    assert "linux/amd64" in " ".join(clone.inside(clone.Options("HEAD", "amd64", "d"), ("true",)))


def test_the_starter_report_is_the_last_line_of_a_good_exit():
    assert clone.parse_states(0, 'npm noise\n{"md": "succeeded"}\n') == {"md": "succeeded"}
    assert clone.parse_states(3, '{"md": "succeeded"}') == {"seed": "exit 3"}
    assert clone.parse_states(0, "") == clone.parse_states(0, "not json") == {"seed": "no report"}


def test_a_container_that_is_not_there_is_not_waited_for_or_measured():
    options = clone.Options("HEAD", "arm64", "d", name="bstudio-09ship-dind-absent")
    with pytest.raises(clone.CloneError, match="did not start"):
        clone.wait_for_daemon(options, timeout_s=0)
    disk = clone.PeakDisk(options)
    disk._sample()
    assert disk.peak_kib == 0


def test_the_script_answers_help():
    done = subprocess.run([sys.executable, str(clone.REPO / "tools" / "release_clean_clone.py"), "--help"],
                          capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "--twice" in done.stdout
