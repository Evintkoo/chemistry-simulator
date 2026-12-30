"""Test only, mounted over the ops image: a backup that waits at one step until it is told to go on.

    backup_paused.py STEP      prints `paused STEP`, then waits for /backups/go
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, "/app/tools")
import backup  # noqa: E402

GO = Path("/backups/go")


def main() -> int:
    wanted = sys.argv[1]

    def pause(step: str) -> None:
        if step != wanted:
            return
        print(f"paused {step}", flush=True)
        while not GO.exists():
            time.sleep(0.2)
        GO.unlink()

    print(backup.backup(backup.database_url(), Path("/data"), Path("/backups"), "manual", pause).name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
