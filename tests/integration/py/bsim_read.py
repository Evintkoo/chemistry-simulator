"""An independent reader of stored files. Standard library only; imports nothing of the product.

    bsim_read.py array <file>     the header and the payload (base64) of a .bsar file, as JSON
    bsim_read.py manifest <dir>   checks every file listed by <dir>/manifest.json
"""
from __future__ import annotations

import base64
import hashlib
import json
import math
import struct
import sys
from pathlib import Path

ITEM_BYTES = {"f64": 8, "f32": 4, "u32": 4, "i32": 4}


class Bad(Exception):
    pass


def read_array(data: bytes) -> tuple[dict, bytes]:
    if len(data) < 12 or data[:4] != b"BSAR":
        raise Bad("bad magic")
    version, reserved, length = struct.unpack_from("<HHI", data, 4)
    if version != 1 or reserved != 0:
        raise Bad(f"bad version {version}/{reserved}")
    start = 12 + length
    if start % 64 != 0 or start > len(data):
        raise Bad(f"bad padding: the payload would start at byte {start}")
    try:
        header = json.loads(data[12:start].rstrip(b" ").decode("utf-8"))
        dtype, shape, stated = header["dtype"], header["shape"], header["payload_bytes"]
        size = ITEM_BYTES[dtype] * math.prod(shape)
    except (ValueError, KeyError, TypeError) as error:
        raise Bad(f"bad header: {error}") from error
    payload = data[start:]
    if not (len(payload) == stated == size):
        raise Bad(f"payload is {len(payload)} bytes, header says {stated}, shape needs {size}")
    return header, payload


def check_manifest(directory: Path) -> int:
    """The number of files that match; raises on the first that does not."""
    try:
        artifacts = json.loads((directory / "manifest.json").read_bytes())["artifacts"]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise Bad(f"manifest.json: {error}") from error
    if not artifacts:
        raise Bad("manifest.json: lists no artifacts")
    for entry in artifacts:
        name = entry["path"]
        if Path(name).name != name:
            raise Bad(f"{name}: not a plain file name")
        try:
            data = (directory / name).read_bytes()
        except OSError as error:
            raise Bad(f"{name}: missing ({error.strerror})") from error
        if len(data) != entry["bytes"]:
            raise Bad(f"{name}: {len(data)} bytes, manifest says {entry['bytes']}")
        if hashlib.sha256(data).hexdigest() != entry["sha256"]:
            raise Bad(f"{name}: sha256 differs from the manifest")
    return len(artifacts)


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[0] not in ("array", "manifest"):
        print(__doc__, file=sys.stderr)
        return 2
    command, target = argv
    try:
        if command == "array":
            header, payload = read_array(Path(target).read_bytes())
            json.dump({"header": header, "payload": base64.b64encode(payload).decode("ascii")}, sys.stdout)
        else:
            print(f"{check_manifest(Path(target))} files match")
    except (Bad, OSError) as error:
        print(f"bsim_read: {target}: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
