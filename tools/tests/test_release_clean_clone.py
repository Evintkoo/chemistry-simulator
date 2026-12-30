"""The clean-clone harness: its fixed commands and limits, the verdict, and one real dind run."""
from __future__ import annotations

import re
import shlex
import subprocess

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
