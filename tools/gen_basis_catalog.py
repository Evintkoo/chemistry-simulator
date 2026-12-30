"""Writes the pinned STO-3G and 6-31G files of Basis Set Exchange and the basis catalog built from them.

Usage: uv run python tools/gen_basis_catalog.py [--check]
"""

import argparse
import hashlib
import json
import sys
import tempfile
from importlib.metadata import version
from pathlib import Path

import basis_set_exchange
import rfc8785

DATA = Path(__file__).resolve().parents[1] / "packages" / "domain-core" / "data"
NAMES = ("sto-3g", "6-31g")
ELEMENTS = list(range(1, 11))


def pretty(value):
    return (json.dumps(value, sort_keys=True, indent=2) + "\n").encode("utf-8")


def shells_of(element_shells, z):
    """Flattens one element: stably sorted by l, an SP shell split into an s and a p shell."""
    shells = []
    for shell in element_shells:
        momenta = shell["angular_momentum"]
        rows = shell["coefficients"]
        exponents = [float(x) for x in shell["exponents"]]
        if len(momenta) == 1 and len(rows) == 1:
            shells.append({"z": z, "l": momenta[0], "exponents": exponents, "coefficients": [float(x) for x in rows[0]]})
        elif len(momenta) == len(rows):
            for l, row in zip(momenta, rows):
                shells.append({"z": z, "l": l, "exponents": exponents, "coefficients": [float(x) for x in row]})
        else:
            raise ValueError(f"z={z}: {len(rows)} coefficient rows for {len(momenta)} angular momenta")
    return sorted(shells, key=lambda s: s["l"])


def entry(name, source_bytes):
    basis = json.loads(source_bytes)
    if not basis.get("version"):
        raise ValueError(f"{name}: the Basis Set Exchange dictionary has no version")
    shells = []
    for z in sorted(basis["elements"], key=int):
        shells.extend(shells_of(basis["elements"][z]["electron_shells"], int(z)))
    return {
        "name": name,
        "version": str(basis["version"]),
        "source": f"basis-set-exchange {version('basis_set_exchange')}",
        "sha256": hashlib.sha256(source_bytes).hexdigest(),
        "shells": shells,
    }


def write_all(out):
    (out / "bse").mkdir(parents=True, exist_ok=True)
    entries = []
    for name in NAMES:
        source = pretty(basis_set_exchange.get_basis(name, elements=ELEMENTS, header=False))
        references = pretty(basis_set_exchange.get_references(name, elements=ELEMENTS))
        (out / "bse" / f"{name}.json").write_bytes(source)
        (out / "bse" / f"{name}.references.json").write_bytes(references)
        entries.append(entry(name, source))
    catalog = {
        "schema": "basis-catalog/1",
        "bse_version": version("basis_set_exchange"),
        "entries": sorted(entries, key=lambda e: e["name"]),
    }
    (out / "basis-catalog.json").write_bytes(rfc8785.dumps(catalog))


def files():
    return ["basis-catalog.json", *(f"bse/{n}{suffix}" for n in NAMES for suffix in (".json", ".references.json"))]


def differing(data):
    """Names of the files under data that do not equal a fresh generation."""
    with tempfile.TemporaryDirectory() as tmp:
        fresh = Path(tmp)
        write_all(fresh)
        return [
            f for f in files()
            if not (data / f).is_file() or (data / f).read_bytes() != (fresh / f).read_bytes()
        ]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare instead of writing")
    parser.add_argument("--data-dir", type=Path, default=DATA)
    args = parser.parse_args(argv)
    if not args.check:
        write_all(args.data_dir)
        return 0
    changed = differing(args.data_dir)
    for name in changed:
        print(f"differs: {name}", file=sys.stderr)
    return 1 if changed else 0


if __name__ == "__main__":
    sys.exit(main())
