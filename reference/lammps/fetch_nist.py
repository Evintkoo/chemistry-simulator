"""Download the NIST SRD 173 cuboid reference and the LFS equation of state into JSON.

Table numbers keep their printed strings, so the printed precision stays known.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import re
import sys
import tarfile
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

CUBOID_URL = ("https://www.nist.gov/mml/csd/chemical-informatics-group/"
              "lennard-jones-fluid-reference-calculations-cuboid-cell")
EOS_URL = ("https://www.nist.gov/mml/csd-mml/informatics/"
           "lammps-md-equation-state-pressure-vs-density-linear-force-shifted-potential")
TARBALL_URL = "https://www.nist.gov/document/ljsampleconfigurations-targz"
# The pages carry the site's own map key, which secret scanners refuse.
ACCESS_TOKEN = re.compile(rb'(_access_token"\s*:\s*")[^"]*')
TARBALL_SHA256 = "3082426689d384196295709961056c7b833c6e525fd890b8eb3933cb1ea100ba"
CONFIGURATIONS = ("1", "2", "3", "4")
# Column groups of the cuboid table, in page order.
SCHEMES = (("LRC, rc*=3.0", "truncate", 3.0),
           ("LRC, rc*=4.0", "truncate", 4.0),
           ("LFS, rc*=3.0", "force_shift", 3.0))


class Tables(HTMLParser):
    """Every <table> of a page as rows of cell strings."""

    def __init__(self) -> None:
        super().__init__()
        self.tables: list[list[list[str]]] = []
        self._row: list[str] | None = None
        self._cell: list[str] | None = None

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self.tables.append([])
        elif tag == "tr" and self.tables:
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._cell = []

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self._cell is not None:
            self._row.append("".join(self._cell).strip())
            self._cell = None
        elif tag == "tr" and self._row is not None:
            self.tables[-1].append(self._row)
            self._row = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell.append(data)


def parse_tables(html: str) -> list[list[list[str]]]:
    parser = Tables()
    parser.feed(html)
    return parser.tables


def parse_configuration(text: str) -> tuple[list[float], list[list[float]]]:
    """Cell and wrapped positions of one NIST sample configuration."""
    lines = [line.split() for line in text.splitlines() if line.strip()]
    cell = [float(v) for v in lines[0]]
    n = int(lines[1][0])
    atoms = lines[2:]
    if len(cell) != 3 or len(atoms) != n:
        raise ValueError(f"expected a 3-d cell and {n} atoms, got {len(cell)} and {len(atoms)}")
    positions = []
    for index, row in enumerate(atoms, start=1):
        if int(row[0]) != index:
            raise ValueError(f"atom {index} is numbered {row[0]}")
        positions.append([wrap(float(v), length) for v, length in zip(row[1:4], cell, strict=True)])
    return cell, positions


def wrap(x: float, length: float) -> float:
    """Into [0, length): the published coordinates are centred on the origin."""
    w = x - length * math.floor(x / length)
    return 0.0 if w >= length else w


def parse_cuboid(html: str, counts: dict[str, int]) -> list[dict]:
    """One row per configuration and scheme: 4 x 3."""
    table = next((t for t in parse_tables(html) if t and t[0][1:] == [s[0] for s in SCHEMES]), None)
    if table is None:
        raise ValueError("cuboid reference table not found")
    body = {row[0]: row[1:] for row in table[2:]}
    rows = []
    for name in CONFIGURATIONS:
        values = body[name]
        if len(values) != 3 * len(SCHEMES):
            raise ValueError(f"configuration {name}: {len(values)} values")
        for i, (_, mode, cutoff) in enumerate(SCHEMES):
            u_pair, w_pair, u_lrc = values[3 * i:3 * i + 3]
            rows.append({"configuration": f"config{name}", "n": counts[f"config{name}"],
                         "cutoff_mode": mode, "cutoff": cutoff,
                         "u_pair": u_pair, "w_pair": w_pair, "u_lrc": u_lrc})
    return rows


def parse_eos(html: str) -> list[dict]:
    """Pressure and energy per particle for every (T, rho) of the tabulated results."""
    table = next((t for t in parse_tables(html)
                  if t and len(t[0]) > 1 and all(h.startswith("kT/") for h in t[0][1:])), None)
    if table is None:
        raise ValueError("equation of state table not found")
    temperatures = [header.split("=")[1].strip() for header in table[0][1:]]
    rows = []
    for line in table[2:]:
        density, cells = line[0], line[1:]
        for temperature in temperatures:
            row = {"temperature": temperature, "density": density}
            if cells[0] == "unstable":
                row["unstable"] = True
                cells = cells[1:]
            else:
                row |= dict(zip(("pressure", "pressure_err", "energy", "energy_err"), cells[:4],
                                strict=True))
                cells = cells[4:]
            rows.append(row)
        if cells:
            raise ValueError(f"density {density}: {len(cells)} unread cells")
    return rows


def read_configurations(tarball: bytes) -> dict[str, tuple[list[float], list[list[float]]]]:
    """The four configurations, read from the archive without unpacking it to disk."""
    found = {}
    with tarfile.open(fileobj=io.BytesIO(tarball), mode="r:gz") as archive:
        for name in CONFIGURATIONS:
            member = archive.extractfile(f"./lj_sample_config_periodic{name}.txt")
            if member is None:
                raise ValueError(f"configuration {name} is not a file")
            found[f"config{name}"] = parse_configuration(member.read().decode("ascii"))
    return found


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "reference-fixture-fetch"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def without_tokens(page: bytes) -> bytes:
    return ACCESS_TOKEN.sub(rb"\1REDACTED", page)


def write_json(path: Path, value: dict) -> None:
    path.write_text(json.dumps(value, separators=(",", ":")) + "\n", encoding="ascii")


def build(cuboid: bytes, eos: bytes, tarball: bytes, out: Path) -> None:
    configurations = read_configurations(tarball)
    counts = {name: len(positions) for name, (_, positions) in configurations.items()}
    cuboid_rows = parse_cuboid(cuboid.decode("utf-8"), counts)
    eos_rows = parse_eos(eos.decode("utf-8"))

    (out / "configs").mkdir(parents=True, exist_ok=True)
    (out / "source").mkdir(exist_ok=True)
    (out / "source" / "cuboid.html").write_bytes(without_tokens(cuboid))
    (out / "source" / "eos.html").write_bytes(without_tokens(eos))
    (out / "source" / "ljsampleconfigurations.tar.gz").write_bytes(tarball)
    for name, (cell, positions) in configurations.items():
        write_json(out / "configs" / f"{name}.json",
                   {"schema": "nist-config/1", "name": name, "sigma": 1.0, "epsilon": 1.0,
                    "cell": cell, "positions": positions})
    write_json(out / "cuboid.json",
               {"schema": "nist-cuboid/1", "source": CUBOID_URL, "rows": cuboid_rows})
    write_json(out / "eos_lfs_2p5.json",
               {"schema": "nist-eos/1", "source": EOS_URL, "n": 10000,
                "convention": {"cutoff_mode": "force_shift", "cutoff": 2.5}, "rows": eos_rows})


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cuboid-url", default=CUBOID_URL)
    parser.add_argument("--eos-url", default=EOS_URL)
    parser.add_argument("--tarball-url", default=TARBALL_URL)
    default_out = Path(__file__).resolve().parents[2] / "fixtures/reference/materials/nist"
    parser.add_argument("--out", type=Path, default=default_out)
    args = parser.parse_args(argv)
    tarball = fetch(args.tarball_url)
    digest = hashlib.sha256(tarball).hexdigest()
    if digest != TARBALL_SHA256:
        print(f"tarball SHA-256 {digest} differs from {TARBALL_SHA256}", file=sys.stderr)
        return 1
    build(fetch(args.cuboid_url), fetch(args.eos_url), tarball, args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
