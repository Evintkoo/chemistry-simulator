import json
import subprocess
import sys

import release_ops

# Two services shaped like the real ones: the second builds on the first through a service context.
# The base image is the one the real file already uses, so nothing new is downloaded.
BASE = "postgres@sha256:6ffe8a1f493d046f17c6ba72238347d9b9c63bf90d1dd385ecee394942eaf8bc"


def compose_file(folder, last_command):
    file = folder / "compose.yaml"
    file.write_text(json.dumps({"services": {
        "ops-image": {"image": "localhost/bstudio-09ship-ops-a:test",
                      "build": {"context": ".", "dockerfile_inline": f"FROM {BASE}\n"}},
        "release-ops": {"image": "localhost/bstudio-09ship-ops-b:test", "entrypoint": last_command,
                        "build": {"context": ".", "additional_contexts": {"ops": "service:ops-image"},
                                  "dockerfile_inline": "FROM ops\n"}}}}))
    return str(file)


def test_the_real_file_is_built_by_name_then_run():
    build, run = release_ops.commands(release_ops.COMPOSE, "p")
    assert build[-3:] == ["build", "ops-image", "release-ops"]
    assert run[-3:] == ["run", "--rm", "release-ops"] and "--build" not in run
    assert (release_ops.REPO / release_ops.COMPOSE).is_file()


def test_builds_runs_and_passes_the_exit_code_on(tmp_path):
    project = "bstudio-09ship-opsunit"
    file = compose_file(tmp_path, ["true"])
    try:
        assert release_ops.main(["--file", file, "--project", project]) == 0
        compose_file(tmp_path, ["sh", "-c", "exit 7"])
        assert release_ops.main(["--file", file, "--project", project]) == 7
    finally:
        subprocess.run(["docker", "compose", "-p", project, "-f", file, "down", "-v", "--rmi", "local"],
                       check=False, capture_output=True)
        subprocess.run(["docker", "rmi", "localhost/bstudio-09ship-ops-a:test",
                        "localhost/bstudio-09ship-ops-b:test"], check=False, capture_output=True)


def test_a_failed_build_stops_before_the_run(tmp_path):
    assert release_ops.main(["--file", str(tmp_path / "missing.yaml"), "--project", "bstudio-09ship-none"]) != 0


def test_the_script_exits_with_the_code_of_the_failed_command(tmp_path):
    script = release_ops.REPO / "tools" / "release_ops.py"
    done = subprocess.run([sys.executable, str(script), "--file", str(tmp_path / "missing.yaml"),
                           "--project", "bstudio-09ship-none"], capture_output=True)
    assert done.returncode != 0
