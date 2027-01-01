import sys
import subprocess
import hashlib
import io
import json
import tarfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

import release_fetch_blood

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def served(tmp_path):
    """A real HTTP server holding one toolchain archive; yields (url, its sha256)."""
    folder = tmp_path / "served"
    folder.mkdir()
    archive = folder / "blood.tar.gz"
    with tarfile.open(archive, "w:gz") as tar:
        info = tarfile.TarInfo("blood")
        info.mode = 0o755
        info.size = 4
        tar.addfile(info, io.BytesIO(b"ELF!"))
    handler = partial(SimpleHTTPRequestHandler, directory=str(folder))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield (f"http://127.0.0.1:{server.server_address[1]}/blood.tar.gz",
           hashlib.sha256(archive.read_bytes()).hexdigest())
    server.shutdown()
    server.server_close()


def versions_file(tmp_path, url, sha256):
    path = tmp_path / "versions.json"
    path.write_text(json.dumps({"blood": {"archives": {
        "linux-arm64": {"url": url, "sha256": sha256},
        "linux-x86_64": {"url": url, "sha256": sha256}}}}))
    return path


def test_good_checksum_unpacks_an_executable(tmp_path, served):
    url, sha256 = served
    dest = tmp_path / "out"
    code = release_fetch_blood.main(["--arch", "arm64", "--dest", str(dest), "--versions",
                                     str(versions_file(tmp_path, url, sha256))])
    assert code == 0
    assert (dest / "blood").read_bytes() == b"ELF!"
    assert (dest / "blood").stat().st_mode & 0o111


def test_bad_checksum_unpacks_nothing(tmp_path, served, capsys):
    url, sha256 = served
    changed = ("0" if sha256[0] != "0" else "1") + sha256[1:]  # F7: one hex digit
    dest = tmp_path / "out"
    code = release_fetch_blood.main(["--arch", "arm64", "--dest", str(dest), "--versions",
                                     str(versions_file(tmp_path, url, changed))])
    assert code == 1
    assert not dest.exists()
    assert "checksum mismatch" in capsys.readouterr().err


def test_amd64_uses_x86_64_archive():
    versions = json.loads((ROOT / "architecture" / "versions.json").read_bytes())
    url, sha256 = release_fetch_blood.archive_for(versions, "amd64")
    assert url.endswith("-linux-x86_64.tar.gz")
    assert sha256 == versions["blood"]["archives"]["linux-x86_64"]["sha256"]
    assert release_fetch_blood.archive_for(versions, "arm64")[0].endswith("-linux-arm64.tar.gz")


def test_the_script_answers_help():
    script = Path(__file__).resolve().parents[1] / "release_fetch_blood.py"
    done = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "usage:" in done.stdout
