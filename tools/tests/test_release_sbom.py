"""The image content gate: the decision table, then the real scanners on tiny images."""
from __future__ import annotations

import sys

import shutil

import copy
import json
import subprocess
import tarfile

import pytest
import yaml

import release_sbom as sbom

POLICY = yaml.safe_load((sbom.REPO / "release" / "licenses" / "policy.yaml").read_text(encoding="utf-8"))


def component(name="pkg", license_id="MIT", purl="pkg:npm/pkg@1"):
    licenses = [{"license": {"id": license_id}}] if license_id else []
    return {"type": "library", "name": name, "version": "1", "purl": purl, "licenses": licenses}


def clean() -> dict:
    return {
        "sbom": {"app": {"components": [component()]}},
        "bases": {"app": "sha256:base"},
        "vulns": [{"image": "app", "id": "CVE-1", "severity": "Medium", "package": "pkg", "version": "1"}],
        "secrets": [],
        "data_directories": ["fixtures/analytic"],
        "reference_data": [{"path": "fixtures/analytic", "license": "MIT"}],
    }


def vuln(severity):
    return {"image": "app", "id": "CVE-2", "severity": severity, "package": "pkg", "version": "1"}


def kinds(reports, policy=POLICY):
    return [p.kind for p in sbom.judge(reports, policy)]


def test_judge_table():
    assert kinds(clean()) == []
    for severity in ("Critical", "High"):
        reports = clean()
        reports["vulns"].append(vuln(severity))
        assert kinds(reports) == ["vulnerability"], severity
        reasoned = {**POLICY, "vulnerability_exceptions": [{"id": "CVE-2", "package": "pkg", "reason": "not reachable"}]}
        assert kinds(reports, reasoned) == []
        bare = {**POLICY, "vulnerability_exceptions": [{"id": "CVE-2", "package": "pkg", "reason": " "}]}
        assert sorted(kinds(reports, bare)) == ["exception", "vulnerability"]
    changes = {
        "GPL": lambda r: r["sbom"]["app"]["components"].append(component(license_id="GPL-3.0-only")),
        "empty licence": lambda r: r["sbom"]["app"]["components"].append(component(license_id="")),
        "unknown licence": lambda r: r["sbom"]["app"]["components"].append(component(license_id="Custom")),
        "empty SBOM": lambda r: r["sbom"]["app"].update(components=[]),
        "no SBOM": lambda r: r.update(sbom={}),
        "unlisted directory": lambda r: r["data_directories"].append("fixtures/new"),
        "empty data licence": lambda r: r["reference_data"][0].update(license=""),
        "secret": lambda r: r["secrets"].append({"where": "tree", "file": "k", "rule": "private-key"}),
    }
    for name, change in changes.items():
        reports = clean()
        change(reports)
        assert len(sbom.judge(reports, POLICY)) == 1, name


def test_os_packages_need_a_reasoned_exception_for_their_base():
    reports = clean()
    reports["sbom"]["app"]["components"].append(component("libc", "GPL-2.0-only", "pkg:deb/debian/libc@1"))
    assert kinds(reports) == ["license"]
    row = {"digest": "sha256:base", "reason": "distribution packages", "confirmed_by": "test"}
    assert kinds(reports, {**POLICY, "os_package_exceptions": [row]}) == []
    other = {**row, "digest": "sha256:other"}
    assert kinds(reports, {**POLICY, "os_package_exceptions": [other]}) == ["license"]
    assert sorted(kinds(reports, {**POLICY, "os_package_exceptions": [{**row, "reason": ""}]})) == ["exception", "license"]


@pytest.mark.parametrize("text, ok", [
    ("MIT", True), ("MIT OR GPL-3.0-only", True), ("MIT AND GPL-3.0-only", False),
    ("(GPL-2.0-only OR MIT) AND ISC", True), ("Apache-2.0 WITH LLVM-exception", True),
    ("", False), ("MIT OR", False), ("MIT MIT", False), ("(MIT", False),
])
def test_license_expression(text, ok):
    assert sbom.license_allowed(text, set(POLICY["allowed_licenses"])) is ok


def test_final_base_follows_stage_names():
    text = "FROM a@sha256:1 AS build\nFROM b@sha256:2 AS slim\nFROM slim AS runtime\nFROM build AS gates\n"
    assert sbom.final_base(text, "runtime") == "sha256:2"
    assert sbom.final_base(text) == "sha256:1"
    assert sbom.final_base("FROM postgres:18\n") is None
    assert sbom.final_base("ARG BASE=a@sha256:3\nFROM ${BASE} AS runtime\n") == "sha256:3"
    assert sbom.final_base("FROM ${UNSET}\n") is None


def test_every_data_directory_of_the_tree_is_listed():
    data = yaml.safe_load((sbom.REPO / "release" / "licenses" / "reference-data.yaml").read_text(encoding="utf-8"))
    rows = {r["path"]: r for r in data["data"]}
    missing = [d for d in sbom.data_directories(sbom.REPO) if d not in rows]
    assert missing == []
    assert all(r["source_url"] and r["rights_note"] for r in rows.values())
    # An empty licence is an open question; the gate keeps failing on it, and only NIST data has one.
    assert all(r["license"] or "nist" in r["path"] for r in rows.values())


def test_extract_skips_links_and_parents(tmp_path):
    (tmp_path / "a").write_text("x")
    archive = tmp_path / "t.tar"
    with tarfile.open(archive, "w") as tar:
        tar.add(tmp_path / "a", arcname="dir/a")
        tar.add(tmp_path / "a", arcname="../escape")
        link = tarfile.TarInfo("dir/link")
        link.type, link.linkname = tarfile.SYMTYPE, "/etc/passwd"
        tar.addfile(link)
    out = tmp_path / "out"
    out.mkdir()
    sbom.extract_files(archive, out)
    assert sorted(p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file()) == ["dir/a"]
    assert not (tmp_path / "escape").exists()


def test_tool_without_a_digest_is_refused(tmp_path):
    (tmp_path / "release").mkdir()
    (tmp_path / "release" / "tools.json").write_text(json.dumps({"syft": "anchore/syft:latest"}))
    with pytest.raises(sbom.ScanError):
        sbom.tool_image(tmp_path, "syft")


# --- the real scanners (F8) ---

def private_key(tmp_path) -> str:
    path = tmp_path / "key"
    subprocess.run(["ssh-keygen", "-q", "-t", "rsa", "-b", "2048", "-m", "PEM", "-N", "", "-f", str(path)], check=True)
    text = path.read_text()
    path.unlink()
    (tmp_path / "key.pub").unlink()
    return text


def git(repo, *args):
    subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", *args],
                   check=True, capture_output=True)


@pytest.mark.heavy
@pytest.mark.parametrize("place", ["tree", "history", "layer", None])
def test_a_generated_key_is_found_wherever_it_is(tmp_path, place):
    gitleaks = sbom.tool_image(sbom.REPO, "gitleaks")
    repo, out, files = tmp_path / "repo", tmp_path / "out", tmp_path / "files"
    for folder in (repo, out, files):
        folder.mkdir()
    git(repo, "init", "-q")
    (repo / "readme").write_text("nothing here\n")
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", "one")
    if place in ("tree", "history"):
        (repo / "id_rsa").write_text(private_key(tmp_path))
    if place == "history":
        git(repo, "add", "-A")
        git(repo, "commit", "-qm", "two")
        git(repo, "rm", "-q", "id_rsa")
        git(repo, "commit", "-qm", "three")
    if place == "layer":
        context = tmp_path / "context"
        context.mkdir()
        (context / "id_rsa").write_text(private_key(tmp_path))
        (context / "Dockerfile").write_text("FROM scratch\nCOPY id_rsa /srv/id_rsa\nCMD [\"/x\"]\n")
        image = "bstudio-09ship-secret-test"
        subprocess.run(["docker", "build", "-q", "-t", image, str(context)], check=True, capture_output=True)
        try:
            container = sbom.run(["docker", "create", image]).strip()
            sbom.run(["docker", "export", "-o", str(tmp_path / "fs.tar"), container])
            sbom.run(["docker", "rm", container])
            sbom.extract_files(tmp_path / "fs.tar", files)
        finally:
            sbom.run(["docker", "image", "rm", image])
    tree = tmp_path / "tree"
    tree.mkdir()
    sbom.working_tree(repo, tree)
    found = {
        "history": sbom.gitleaks_findings(gitleaks, "git", repo, out, "history"),
        "tree": sbom.gitleaks_findings(gitleaks, "dir", tree, out, "tree"),
        "layer": sbom.gitleaks_findings(gitleaks, "dir", files, out, "layer"),
    }
    assert [name for name, hits in found.items() if hits] == ([place] if place else [])
    reports = clean()
    reports["secrets"] = [f for hits in found.values() for f in hits]
    assert bool(sbom.judge(copy.deepcopy(reports), POLICY)) == (place is not None)


@pytest.mark.heavy
def test_the_command_scans_a_real_image_with_the_pinned_scanners(tmp_path, capsys):
    """A small tree and a small image: the scanners, the export and the reports are the real ones."""
    image = "localhost/bstudio-app:sbom-test"
    for path, text in (("release/VERSION", "sbom-test\n"), ("images/app.Dockerfile", "FROM busybox:1.36\n"),
                       ("release/licenses/policy.yaml", "allowed_licenses: []\n"),
                       ("release/licenses/reference-data.yaml", "data: []\n"), ("fixtures/a/x.txt", "x\n")):
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(text)
    shutil.copy(sbom.REPO / "release" / "tools.json", tmp_path / "release" / "tools.json")
    git = ["git", "-C", str(tmp_path), "-c", "user.name=t", "-c", "user.email=t@t"]
    for args in (["init", "-q"], ["add", "-A"], ["commit", "-qm", "one"]):
        subprocess.run([*git, *args], check=True)
    subprocess.run(["docker", "build", "-q", "-t", image, str(tmp_path / "images"), "-f",
                    str(tmp_path / "images" / "app.Dockerfile")], check=True, capture_output=True)
    out = tmp_path / "out"
    try:
        code = sbom.main(["scan", "--out", str(out), "--image", image], root=tmp_path)
    finally:
        subprocess.run(["docker", "image", "rm", image], check=True, capture_output=True)
    err = capsys.readouterr().err
    assert code == 1 and "fixtures/a" in err
    assert json.loads((out / "sbom.json").read_text())[image]["components"]
    assert json.loads((out / "secrets.json").read_text()) == []
    assert image in (out / "licenses.txt").read_text()


def test_images_bases_and_the_wrong_architecture(tmp_path):
    assert sbom.default_images(sbom.REPO) == [f"localhost/bstudio-{n}:0.1.0" for n in ("app", "engine", "ops")]
    bases = sbom.image_bases(sbom.REPO, [*sbom.default_images(sbom.REPO), "other:1"])
    assert len(bases) == 3 and all(b.startswith("sha256:") for b in bases.values())
    assert sbom.host_arch() in ("arm64", "amd64")
    with pytest.raises(sbom.ScanError, match="exited 7"):
        sbom.run(["sh", "-c", "exit 7"])
    wrong = "amd64" if sbom.host_arch() == "arm64" else "arm64"
    # scan_image only inspects, so a fresh machine needs the image first.
    subprocess.run(["docker", "pull", "-q", "busybox:1.36"], check=True, capture_output=True)
    with pytest.raises(sbom.ScanError, match=f"not {wrong}"):
        sbom.scan_image(sbom.REPO, "busybox:1.36", wrong, tmp_path, tmp_path)


def test_a_missing_image_is_reported(tmp_path, capsys):
    assert sbom.main(["scan", "--out", str(tmp_path), "--image", "localhost/no-such:0"]) == 1
    assert "release_sbom:" in capsys.readouterr().err


def test_the_script_answers_help():
    done = subprocess.run([sys.executable, str(sbom.REPO / "tools" / "release_sbom.py"), "--help"],
                          capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "scan" in done.stdout


def test_a_scanner_that_writes_no_report_is_an_error(tmp_path):
    # `true` instead of a scan mode: the container succeeds and writes nothing.
    with pytest.raises(sbom.ScanError, match="no report"):
        sbom.gitleaks_findings("busybox:1.36", "true", tmp_path, tmp_path, "x")


def test_links_are_not_copied_and_an_unpinned_base_is_not_listed(tmp_path):
    subprocess.run(["git", "-C", str(tmp_path), "init", "-q"], check=True)
    (tmp_path / "images").mkdir()
    (tmp_path / "images" / "app.Dockerfile").write_text("FROM busybox:1.36\n")
    (tmp_path / "link").symlink_to(tmp_path / "images" / "app.Dockerfile")
    sbom.working_tree(tmp_path, tmp_path / "copy")
    assert [p.name for p in (tmp_path / "copy").rglob("*") if p.is_file()] == ["app.Dockerfile"]
    assert sbom.image_bases(tmp_path, ["localhost/bstudio-app:1"]) == {}
    assert sbom.component_licenses({"licenses": [{"license": {}}, {"expression": "MIT"}]}) == ["MIT"]
