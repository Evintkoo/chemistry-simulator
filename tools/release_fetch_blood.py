"""Download the pinned Blood toolchain, check its SHA-256, and only then unpack it."""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVES = {"arm64": "linux-arm64", "amd64": "linux-x86_64"}


def archive_for(versions: dict, arch: str) -> tuple[str, str]:
    pin = versions["blood"]["archives"][ARCHIVES[arch]]
    return pin["url"], pin["sha256"]


def fetch(url: str, sha256: str, dest: Path) -> None:
    with tempfile.TemporaryDirectory() as temp:
        archive = Path(temp) / "blood.tar.gz"
        digest = hashlib.sha256()
        with urllib.request.urlopen(url, timeout=300) as response, archive.open("wb") as out:
            while chunk := response.read(1024 * 1024):
                digest.update(chunk)
                out.write(chunk)
        if digest.hexdigest() != sha256:
            raise ValueError(f"checksum mismatch for {url}: got {digest.hexdigest()}, "
                             f"expected {sha256}")
        dest.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive) as tar:
            tar.extractall(dest, filter="data")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="release_fetch_blood.py", description=__doc__)
    parser.add_argument("--arch", required=True, choices=ARCHIVES)
    parser.add_argument("--dest", required=True, type=Path)
    parser.add_argument("--versions", type=Path, default=ROOT / "architecture" / "versions.json")
    args = parser.parse_args(argv)
    url, sha256 = archive_for(json.loads(args.versions.read_bytes()), args.arch)
    try:
        fetch(url, sha256, args.dest)
    except (OSError, ValueError, tarfile.TarError) as error:
        print(f"release_fetch_blood: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
