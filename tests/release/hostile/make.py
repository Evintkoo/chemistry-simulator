"""Writes the hostile uploads of hostile.spec.ts into a folder; nothing of this is committed.

    make.py OUT_DIR
"""
from __future__ import annotations

import gzip
import io
import sys
import tarfile
import zipfile
from pathlib import Path

MAX_UPLOAD = 64 * 1024 * 1024
XYZ = b"1\nLattice=\"10 0 0 0 10 0 0 0 10\"\nA 0 0 0\n"


def files() -> dict[str, bytes]:
    bomb = io.BytesIO()
    with zipfile.ZipFile(bomb, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("bomb.xyz", bytes(100 * 1024 * 1024))
    tar = io.BytesIO()
    with tarfile.open(fileobj=tar, mode="w") as archive:
        member = tarfile.TarInfo("../../etc/passwd")
        member.size = len(XYZ)
        archive.addfile(member, io.BytesIO(XYZ))
    return {
        "too_big.xyz": b"1\n" + b" " * (MAX_UPLOAD - 1),  # 64 MiB + 1 byte
        "max_size.xyz": b"\n" * MAX_UPLOAD,
        "bad_utf8.xyz": b"1\n\xff\xfe\nA 0 0 0\n",
        "long_line.xyz": b"1\n" + b"x" * (10 * 1000 * 1000) + b"\nA 0 0 0\n",
        "huge_count.xyz": b"1000000000\nc\nA 0 0 0\n",
        "nan.xyz": b"1\nc\nA nan nan nan\n",
        "bomb.xyz": bomb.getvalue(),
        "gzip.xyz": gzip.compress(XYZ, mtime=0),
        "tar.xyz": tar.getvalue(),
        "passwd": b"root:x:0:0:root:/root:/bin/sh\n",
    }


def main(argv: list[str]) -> int:
    out = Path(argv[1])
    out.mkdir(parents=True, exist_ok=True)
    for name, content in files().items():
        (out / name).write_bytes(content)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
