"""Initial JavaScript budget: what the browser loads before any dynamic import (NFR-1)."""
import argparse
import gzip
import json
import sys
from pathlib import Path

FORBIDDEN = ("three", "echarts", "zrender")


def initial_chunks(manifest):
    """Keys of the entry chunks and everything they import statically."""
    todo = [key for key, chunk in manifest.items() if chunk.get("isEntry")]
    seen = []
    while todo:
        key = todo.pop()
        if key not in seen:
            seen.append(key)
            todo.extend(manifest[key].get("imports", []))
    return sorted(seen)


def forbidden_packages(modules):
    found = set()
    for module in modules:
        parts = module.replace("\\", "/").split("/node_modules/")
        # The last node_modules segment names the package that owns the file.
        if len(parts) > 1 and parts[-1].split("/")[0] in FORBIDDEN:
            found.add(parts[-1].split("/")[0])
    return sorted(found)


def check(dist, limit):
    """Returns (report lines, failure lines)."""
    manifest = json.loads((dist / ".vite" / "manifest.json").read_text())
    modules = json.loads((dist / ".vite" / "chunk-modules.json").read_text())
    report, failures, total = [], [], 0
    keys = initial_chunks(manifest)
    if not keys:
        failures.append("the manifest has no entry chunk")
    for key in keys:
        file = manifest[key]["file"]
        if not file.endswith(".js"):
            continue
        size = len(gzip.compress((dist / file).read_bytes(), compresslevel=6, mtime=0))
        total += size
        report.append(f"{size:>9}  {file}")
        if file not in modules:
            failures.append(f"{file}: not in the module list")
            continue
        for package in forbidden_packages(modules[file]):
            failures.append(f"{file}: the initial load contains {package}")
    report.append(f"{total:>9}  total (limit {limit})")
    if total > limit:
        failures.append(f"initial JavaScript is {total} bytes gzip, over the limit of {limit}")
    return report, failures


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, required=True)
    parser.add_argument("--limit", type=int, required=True)
    args = parser.parse_args(argv)
    try:
        report, failures = check(args.dist, args.limit)
    except (OSError, ValueError, KeyError) as error:
        print(f"check_bundle: cannot read the build: {error}", file=sys.stderr)
        return 1
    print("\n".join(report))
    for failure in failures:
        print(f"check_bundle: {failure}", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
