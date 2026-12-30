"""A throwaway git repository for the tests of merge_order.py and check_fixes.py."""
from __future__ import annotations

import subprocess
from pathlib import Path


class Repo:
    def __init__(self, root: Path) -> None:
        self.root = root
        root.mkdir(parents=True, exist_ok=True)
        self.git("init", "-q", "-b", "main")
        for key, value in (("user.name", "t"), ("user.email", "t@localhost"), ("commit.gpgsign", "false"), ("tag.gpgsign", "false"), ("tag.forceSignAnnotated", "false")):
            self.git("config", key, value)

    def git(self, *args: str) -> str:
        return subprocess.run(["git", *args], cwd=self.root, check=True, capture_output=True,
                              encoding="utf-8").stdout.strip()

    def commit(self, files: dict[str, str], message: str = "change") -> str:
        for name, text in files.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        self.git("add", *files)
        self.git("commit", "-q", "-m", message)
        return self.git("rev-parse", "HEAD")

    def branch(self, name: str, files: dict[str, str], start: str = "main") -> None:
        self.git("checkout", "-q", "-b", name, start)
        self.commit(files, name)
        self.git("checkout", "-q", "main")
