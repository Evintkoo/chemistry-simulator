"""SBOM, licence, secret and vulnerability gate of the shipped images (plan 09 Task 8, FR-908).

`scan` runs the pinned scanners (release/tools.json) on the given images and on this repository;
`judge` alone decides what fails.
"""
from __future__ import annotations

import argparse
import json
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from dataclasses import dataclass
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[1]
FIXTURE_ROOTS = ("fixtures", "packages/domain-core/data")
FAILING_SEVERITIES = ("critical", "high")


class ScanError(Exception):
    """A scanner that could not run; nothing can be said about the content."""


@dataclass(frozen=True)
class Problem:
    kind: str
    subject: str
    detail: str

    def __str__(self) -> str:
        return f"{self.kind}: {self.subject}: {self.detail}"


# --- the decision, pure ---

def license_allowed(expression: str, allowed: set[str]) -> bool:
    """An SPDX expression: every part of an AND, one part of an OR. Unreadable is not allowed."""
    tokens = re.findall(r"\(|\)|[^\s()]+", expression)
    at = 0

    def peek() -> str:
        return tokens[at] if at < len(tokens) else ""

    def take() -> str:
        nonlocal at
        at += 1
        return tokens[at - 1]

    def any_of() -> bool:
        ok = all_of()
        while peek() == "OR":
            take()
            right = all_of()
            ok = ok or right
        return ok

    def all_of() -> bool:
        ok = one()
        while peek() == "AND":
            take()
            right = one()
            ok = ok and right
        return ok

    def one() -> bool:
        token = take() if at < len(tokens) else ""
        if token == "(":
            ok = any_of()
            if peek() != ")":
                raise ValueError(expression)
            take()
            return ok
        if token in ("", ")", "OR", "AND", "WITH"):
            raise ValueError(expression)
        if peek() == "WITH":  # an exception only adds permissions
            take()
            take()
        return token in allowed

    try:
        result = any_of()
    except (ValueError, IndexError):
        return False
    return result and at == len(tokens)


def component_licenses(component: dict) -> list[str]:
    """The licences of one CycloneDX component: ids, names or expressions."""
    found = []
    for entry in component.get("licenses") or []:
        inner = entry.get("license") or {}
        text = entry.get("expression") or inner.get("id") or inner.get("name") or ""
        if text:
            found.append(text)
    return found


def is_os_package(component: dict) -> bool:
    return str(component.get("purl", "")).startswith(("pkg:deb/", "pkg:apk/", "pkg:rpm/"))


def _sbom_problems(reports: dict, policy: dict) -> list[Problem]:
    allowed = set(policy.get("allowed_licenses") or [])
    excepted: dict[str, str] = {}
    problems = []
    for row in policy.get("os_package_exceptions") or []:
        if str(row.get("reason") or "").strip() and str(row.get("digest") or ""):
            excepted[row["digest"]] = row["reason"]
        else:
            problems.append(Problem("exception", str(row.get("digest")), "exception without reason"))
    if not reports.get("sbom"):
        return problems + [Problem("sbom", "-", "no SBOM")]
    for image, document in sorted(reports["sbom"].items()):
        components = [c for c in document.get("components") or [] if c.get("type") != "file"]
        if not components:
            problems.append(Problem("sbom", image, "empty SBOM"))
        base = (reports.get("bases") or {}).get(image)
        for component in components:
            if component.get("type") == "operating-system":
                continue
            if is_os_package(component) and base in excepted:
                continue
            name = f"{image} {component.get('name')}@{component.get('version', '')}"
            licenses = component_licenses(component)
            if not licenses:
                problems.append(Problem("license", name, "no licence"))
            for text in licenses:
                if not license_allowed(text, allowed):
                    problems.append(Problem("license", name, f"{text} is not allowed"))
    return problems


def _vuln_problems(reports: dict, policy: dict) -> list[Problem]:
    problems = []
    excepted = set()
    for row in policy.get("vulnerability_exceptions") or []:
        if str(row.get("reason") or "").strip():
            excepted.add((row.get("id"), row.get("package")))
        else:
            problems.append(Problem("exception", str(row.get("id")), "exception without reason"))
    for found in reports.get("vulns") or []:
        if found["severity"].lower() not in FAILING_SEVERITIES:
            continue
        if (found["id"], found["package"]) not in excepted:
            problems.append(Problem("vulnerability", f"{found['image']} {found['package']} {found['version']}",
                                    f"{found['id']} {found['severity']}"))
    return problems


def _data_problems(reports: dict) -> list[Problem]:
    rows = {r.get("path"): r for r in reports.get("reference_data") or []}
    problems = []
    for folder in reports.get("data_directories") or []:
        row = rows.get(folder)
        if row is None:
            problems.append(Problem("reference-data", folder, "directory is not listed"))
        elif not str(row.get("license") or "").strip():
            problems.append(Problem("reference-data", folder, "empty licence"))
    return problems


def judge(reports: dict, policy: dict) -> list[Problem]:
    """Every reason to fail, from the collected reports."""
    secrets = [Problem("secret", f"{f['where']}:{f['file']}", f["rule"]) for f in reports.get("secrets") or []]
    return _sbom_problems(reports, policy) + _vuln_problems(reports, policy) + secrets + _data_problems(reports)


# --- collecting ---

def data_directories(root: Path) -> list[str]:
    """Every directory below the reference data roots that holds a file."""
    found = set()
    for top in FIXTURE_ROOTS:
        for path in (root / top).rglob("*"):
            if path.is_file() and "__pycache__" not in path.parts and not path.name.startswith("."):
                found.add(path.parent.relative_to(root).as_posix())
    return sorted(found)


def final_base(dockerfile: str, target: str | None = None) -> str | None:
    """The `sha256:` digest of the image the final (or `target`) stage starts from."""
    stages: dict[str, str] = {}
    last = None
    # The images pin their bases in `ARG NAME=image@sha256:...` lines above the first FROM.
    defaults = dict(re.findall(r"^\s*ARG\s+(\w+)=(\S+)", dockerfile, re.MULTILINE))
    dockerfile = re.sub(r"\$\{(\w+)\}", lambda found: defaults.get(found[1], found[0]), dockerfile)
    for line in dockerfile.splitlines():
        match = re.match(r"\s*FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?", line, re.IGNORECASE)
        if match:
            base = stages.get(match[1], match[1])
            last = base
            if match[2]:
                stages[match[2]] = base
    base = stages.get(target) if target else last
    if base is None or "@" not in base:
        return None
    return base.split("@", 1)[1]


def tool_image(root: Path, name: str) -> str:
    """The digest-pinned developer image of `release/tools.json`."""
    document = json.loads((root / "release" / "tools.json").read_text(encoding="utf-8"))
    entry = (document.get("images") or document).get(name)
    ref = entry if isinstance(entry, str) else (entry or {}).get("image", "")
    if "@sha256:" not in ref:
        raise ScanError(f"release/tools.json has no digest pin for {name}")
    return ref


def run(argv: list[str], ok: tuple[int, ...] = (0,)) -> str:
    done = subprocess.run(argv, capture_output=True, text=True, check=False)
    if done.returncode not in ok:
        raise ScanError(f"{argv[0]} {argv[1]} exited {done.returncode}: {done.stderr.strip()[-2000:]}")
    return done.stdout


def extract_files(archive: Path, dest: Path) -> None:
    """The regular files of an exported image; links and devices are never created."""
    with tarfile.open(archive) as tar:
        for member in tar:
            parts = Path(member.name).parts
            if not member.isfile() or ".." in parts or member.name.startswith("/"):
                continue
            target = dest.joinpath(*parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            source = tar.extractfile(member)
            assert source is not None
            with source, target.open("wb") as out:
                shutil.copyfileobj(source, out)


def gitleaks_findings(image: str, mode: str, folder: Path, out: Path, where: str) -> list[dict]:
    """`mode` is `git` (history) or `dir` (files). Exit 1 means findings, listed in the report."""
    report = f"{where}.gitleaks.json"
    run(["docker", "run", "--rm", "--network", "none", "-v", f"{folder.resolve()}:/scan:ro",
         "-v", f"{out.resolve()}:/out", image, mode, "/scan", "--no-banner", "--redact",
         "--report-format", "json", "--report-path", f"/out/{report}"], ok=(0, 1))
    path = out / report
    if not path.is_file():
        raise ScanError(f"gitleaks wrote no report for {where}")
    findings = json.loads(path.read_text(encoding="utf-8") or "[]")
    return [{"where": where, "file": f.get("File", ""), "line": f.get("StartLine"), "rule": f.get("RuleID", "")}
            for f in findings]


def working_tree(root: Path, dest: Path) -> None:
    """A copy of the tracked and untracked, not ignored, files."""
    names = subprocess.run(["git", "-C", str(root), "ls-files", "-z", "-co", "--exclude-standard"],
                           capture_output=True, check=True).stdout.split(b"\0")
    for raw in filter(None, names):
        source = root / raw.decode()
        if source.is_file() and not source.is_symlink():
            target = dest / raw.decode()
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)


def scan_image(root: Path, image: str, arch: str, work: Path, out: Path) -> tuple[dict, list[dict], list[dict]]:
    """SBOM, vulnerabilities and filesystem secrets of one local image."""
    slug = re.sub(r"[^A-Za-z0-9_.-]+", "-", image)
    found_arch = run(["docker", "image", "inspect", "--format", "{{.Architecture}}", image]).strip()
    if found_arch != arch:
        raise ScanError(f"{image} is {found_arch}, not {arch}")
    run(["docker", "save", "-o", str(work / f"{slug}.tar"), image])
    sbom_text = run(["docker", "run", "--rm", "-v", f"{work.resolve()}:/in:ro", tool_image(root, "syft"),
                     "scan", f"docker-archive:/in/{slug}.tar", "-o", "cyclonedx-json"])
    (work / f"{slug}.cdx.json").write_text(sbom_text, encoding="utf-8")
    # grype fetches its vulnerability database, so this container alone needs the network.
    matches = json.loads(run(["docker", "run", "--rm", "-v", f"{work.resolve()}:/in:ro",
                              tool_image(root, "grype"), f"sbom:/in/{slug}.cdx.json", "-o", "json"]))
    vulns = [{"image": image, "id": m["vulnerability"]["id"], "severity": m["vulnerability"].get("severity", ""),
              "package": m["artifact"]["name"], "version": m["artifact"].get("version", "")}
             for m in matches.get("matches", [])]
    container = run(["docker", "create", image]).strip()
    try:
        run(["docker", "export", "-o", str(work / f"{slug}.fs.tar"), container])
    finally:
        run(["docker", "rm", container])
    files = work / f"{slug}.fs"
    files.mkdir()
    extract_files(work / f"{slug}.fs.tar", files)
    secrets = gitleaks_findings(tool_image(root, "gitleaks"), "dir", files, out, f"image-{slug}")
    return json.loads(sbom_text), vulns, secrets


def collect(root: Path, images: list[str], bases: dict[str, str], arch: str, out: Path) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    gitleaks = tool_image(root, "gitleaks")
    reports: dict = {"sbom": {}, "vulns": [], "secrets": [], "bases": bases}
    with tempfile.TemporaryDirectory(prefix="bstudio-sbom-") as folder:
        work = Path(folder)
        for image in images:
            document, vulns, secrets = scan_image(root, image, arch, work, out)
            reports["sbom"][image] = document
            reports["vulns"] += vulns
            reports["secrets"] += secrets
        tree = work / "tree"
        tree.mkdir()
        working_tree(root, tree)
        reports["secrets"] += gitleaks_findings(gitleaks, "git", root, out, "history")
        reports["secrets"] += gitleaks_findings(gitleaks, "dir", tree, out, "tree")
    data = yaml.safe_load((root / "release" / "licenses" / "reference-data.yaml").read_text(encoding="utf-8"))
    reports["reference_data"] = data.get("data") or []
    reports["data_directories"] = data_directories(root)
    return reports


def write_reports(reports: dict, out: Path) -> None:
    def save(name: str, value: object) -> None:
        (out / name).write_text(json.dumps(value, indent=1) + "\n", encoding="utf-8")

    save("sbom.json", reports["sbom"])
    save("vulns.json", reports["vulns"])
    save("secrets.json", reports["secrets"])
    lines = [f"{image}\t{c.get('name')}\t{c.get('version', '')}\t{'; '.join(component_licenses(c))}"
             for image, document in sorted(reports["sbom"].items())
             for c in document.get("components") or [] if c.get("type") != "file"]
    (out / "licenses.txt").write_text("".join(line + "\n" for line in lines), encoding="utf-8")


def default_images(root: Path) -> list[str]:
    version = (root / "release" / "VERSION").read_text(encoding="utf-8").strip()
    return [f"localhost/bstudio-{name}:{version}" for name in ("app", "engine", "ops")]


def image_bases(root: Path, images: list[str]) -> dict[str, str]:
    """The base digest of each image built from `images/<name>.Dockerfile`."""
    bases = {}
    for image in images:
        match = re.search(r"bstudio-(app|engine|ops)\b", image)
        if match:
            text = (root / "images" / f"{match[1]}.Dockerfile").read_text(encoding="utf-8")
            digest = final_base(text, "runtime" if match[1] == "engine" else None)
            if digest:
                bases[image] = digest
    return bases


def host_arch() -> str:
    return "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "amd64"


def main(argv: list[str] | None = None, *, root: Path = REPO) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    scan = commands.add_parser("scan")
    scan.add_argument("--arch", choices=("arm64", "amd64"), default=host_arch())
    scan.add_argument("--out", type=Path, required=True)
    scan.add_argument("--image", action="append", help="default: the three images of release/VERSION")
    args = parser.parse_args(argv)
    try:
        images = args.image or default_images(root)
        reports = collect(root, images, image_bases(root, images), args.arch, args.out)
        policy = yaml.safe_load((root / "release" / "licenses" / "policy.yaml").read_text(encoding="utf-8"))
    except (ScanError, OSError, subprocess.CalledProcessError) as error:
        print(f"release_sbom: {error}", file=sys.stderr)
        return 1
    write_reports(reports, args.out)
    problems = judge(reports, policy)
    for problem in problems:
        print(problem, file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
