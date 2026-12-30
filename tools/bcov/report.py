"""Measure which lines, branches and functions of Blood packages the tests reach.

python3 tools/bcov/report.py --packages DIR... --out FILE [--run CMD]... [--verbose]
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert import SEEDS, ConvertError, Tree, blood, convert, solve  # noqa: E402
from instrument import Block, BlockError, blocks  # noqa: E402
from srcmask import mask  # noqa: E402

TOOL_DIR = Path(__file__).resolve().parent
TEST_TIMEOUT_S = 600
# A measured build records every block, so a test may need several times what it declares.
MEASURED_SLOWDOWN = 4


def limit_s(declared_s: int) -> int:
    """How long one converted test may run."""
    return max(TEST_TIMEOUT_S, MEASURED_SLOWDOWN * declared_s)


class BcovError(Exception):
    pass


def host_target() -> str:
    arm = platform.machine().lower() in ("arm64", "aarch64")
    if sys.platform == "darwin":
        return "macos-arm64"
    return "linux-arm64" if arm else "linux-amd64"


def manifest_field(manifest: str, name: str) -> str | None:
    found = re.search(rf'(?m)^\s*{name}:\s*"([^"]*)"', manifest)
    return found.group(1) if found else None


def find_root(package: Path) -> Path:
    """The workspace that holds the package, or the package itself when it stands alone."""
    for folder in [package, *package.parents]:
        if (folder / "workspace.blood").is_file():
            return folder
    return package


def members_needed(root: Path, package: Path) -> list[str]:
    """The workspace members the package depends on, and itself.

    Others are left out while it is tested: they would refuse the grants its tests add.
    """
    workspace = (root / "workspace.blood").read_text(encoding="utf-8")
    listed = re.search(r"members:\s*\[(.*?)\]", workspace, re.S).group(1)
    by_name = {}
    for member in re.findall(r'"([^"]+)"', listed):
        manifest = (root / member / "package.blood").read_text(encoding="utf-8")
        by_name[manifest_field(manifest, "name")] = (member, manifest)
    needed: list[str] = []
    wanted = [manifest_field((package / "package.blood").read_text(encoding="utf-8"), "name")]
    while wanted:
        member, manifest = by_name[wanted.pop()]
        if member not in needed:
            needed.append(member)
            wanted += [n for n in re.findall(r'Dep\s*\{\s*name:\s*"([^"]+)"', manifest) if n in by_name]
    return needed


def copy_sources(root: Path, tree: Path) -> None:
    """A fresh copy of what git tracks or would track, plus the generated build information."""
    shutil.rmtree(tree, ignore_errors=True)
    listed = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "-z"], cwd=root,
                            capture_output=True, encoding="utf-8")
    if listed.returncode == 0 and listed.stdout:
        names = [n for n in listed.stdout.split("\0") if n]
    else:
        names = [str(p.relative_to(root)) for p in root.rglob("*")
                 if p.is_file() and ".dev" not in p.relative_to(root).parts]
    names += [str(p.relative_to(root)) for p in root.glob("apps/*/src/build_info.blood")]
    for name in names:
        source = root / name
        if source.is_file():
            target = tree / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
    for modules in [root / "node_modules", *root.glob("apps/*/node_modules"),
                    *root.glob("packages/*/node_modules")]:
        # Blood refuses a symbolic link inside a package.
        if modules.is_dir() and not (modules.parent / "package.blood").is_file():
            link = tree / modules.relative_to(root)
            link.parent.mkdir(parents=True, exist_ok=True)
            link.symlink_to(modules)


def merged_manifest(manifest: str) -> str:
    """`package.blood` with the test dependencies and test grants moved into the normal ones.

    The program that runs the tests reads its arguments, so it is granted `.Env` too.
    """
    manifest = _move_test_entries(manifest)
    caps = re.search(r"(?m)^\s*caps:\s*\[(.*?)\]", manifest)
    if not caps:
        return re.sub(r"\n\}\s*$", "\n    caps: [.Env]\n}\n", manifest)
    if ".Env" in _items(caps.group(1)):
        return manifest
    return manifest[:caps.start(1)] + ", ".join([*_items(caps.group(1)), ".Env"]) + manifest[caps.end(1):]


def _move_test_entries(manifest: str) -> str:
    for name in ("deps", "caps"):
        test = re.search(rf"(?ms)^\s*test_{name}:\s*\[(.*?)\]\s*?$\n?", manifest)
        if not test:
            continue
        manifest = manifest[:test.start()] + manifest[test.end():]
        normal = re.search(rf"(?ms)^(\s*{name}:\s*)\[(.*?)\]\s*?$", manifest)
        items = _items(normal.group(2) if normal else "")
        for item in _items(test.group(1)):
            if item not in items:
                items.append(item)
        separator = "\n        " if name == "deps" else ", "
        body = separator.join(items)
        if name == "deps":
            body = f"\n        {body}\n    "
        if normal:
            manifest = manifest[:normal.start()] + f"{normal.group(1)}[{body}]" + manifest[normal.end():]
        else:
            manifest = re.sub(r"\n\}\s*$", lambda _: f"\n    {name}: [{body}]\n}}\n", manifest)
    return manifest


def _items(text: str) -> list[str]:
    """The entries of a manifest list: `Dep { ... }` records, or `.Name` capabilities."""
    return re.findall(r"Dep\s*\{(?:[^{}]|\{[^{}]*\})*\}|\.[A-Za-z]\w*", text)


class Run:
    def __init__(self, root: Path, packages: list[Path], verbose: bool) -> None:
        self.root = root
        self.packages = packages
        self.verbose = verbose
        coverage = root / ".dev" / "coverage"
        self.tree = coverage / "tree"
        self.work = coverage / "bcov"
        # The path is written into every compiled piece, so it must never change for one `--db`.
        self.hits = self.work / "hits"
        self.db = self.work / "db"
        self.names = [manifest_field((p / "package.blood").read_text(encoding="utf-8"), "name")
                      for p in packages]
        self.env = dict(os.environ, BLOOD_JOBS=os.environ.get("BLOOD_JOBS", "2"),
                        BLOOD_OBJ_CACHE="0", BLOOD_CC=str(TOOL_DIR / "clang"),
                        BCOV_PREFIXES=",".join(self.names), BCOV_HITS=str(self.hits),
                        BCOV_LL=str(self.work / "ll"),
                        PATH=f"{TOOL_DIR}{os.pathsep}{os.environ['PATH']}")

    def say(self, text: str) -> None:
        if self.verbose:
            print(text, file=sys.stderr, flush=True)

    def build(self, entry: str, output: Path, cwd: Path) -> None:
        # Blood keeps finished programs in its store and would not call clang again.
        shutil.rmtree(self.db, ignore_errors=True)
        output.parent.mkdir(parents=True, exist_ok=True)
        args = ["--db", str(self.db), "build", "--dev", "--symbols", entry, "-o", str(output)]
        self.say(f"blood {shlex.join(args)}")
        result = blood(args, cwd, self.env)
        if result.returncode != 0:
            raise BcovError(f"build of {entry} failed:\n{result.stdout}{result.stderr}")

    def build_program(self, package: Path) -> None:
        manifest = (package / "package.blood").read_text(encoding="utf-8")
        entry = manifest_field(manifest, "entry")
        relative = package.relative_to(self.root)
        if entry is None or relative.parts[:1] != ("apps",):
            return
        name = package.name.removesuffix("-cli")
        copy = self.tree / relative
        # Always anew: a file copied from the checkout may name the target of its last container build.
        if (self.tree / "tools" / "build.py").is_file():
            subprocess.run([sys.executable, "tools/build.py", name, "--info-only", "--git", "coverage"],
                           cwd=self.tree, check=True)
        self.build(entry, self.tree / "dist" / "bin" / host_target() / name, copy)

    def run_tests(self, package: Path) -> None:
        relative = package.relative_to(self.root)
        copy = self.tree / relative
        manifest_path = copy / "package.blood"
        lock = self.tree / "package.lock"
        workspace = self.tree / "workspace.blood"
        saved = {manifest_path: manifest_path.read_text(encoding="utf-8")}
        for path in (lock, workspace):
            if path.is_file():
                saved[path] = path.read_text(encoding="utf-8")
        files = {}
        count = 0
        removed = {}
        for path in sorted((copy / "src").rglob("*_tests.blood")):
            removed[path] = path.read_text(encoding="utf-8")
            source, tests = convert(removed[path], count)
            count += len(tests)
            # Blood leaves `*_tests.blood` files out of programs, hence the new name.
            files[path.with_name(path.name.removesuffix("_tests.blood") + "_cov.blood")] = (source, tests)
        if count == 0:
            return
        for path in removed:
            path.unlink()
        try:
            manifest = merged_manifest(saved[manifest_path])
            # Only the entry is a program root, and only a root may call another `main`.
            manifest = re.sub(r'(?m)^\s*entry:.*\n', "", manifest)
            manifest = manifest.replace("{", '{\n    entry: "bcov_main.main"', 1)
            manifest_path.write_text(manifest, encoding="utf-8")
            if workspace in saved:
                members = ", ".join(f'"{m}"' for m in members_needed(self.root, package))
                workspace.write_text(re.sub(r"(?s)members:\s*\[.*?\]", f"members: [{members}]",
                                            saved[workspace]), encoding="utf-8")
            if lock in saved:
                lock.write_text(re.sub(r"(?m)^\s*test_only: true\n", "", saved[lock]), encoding="utf-8")
            tree = Tree(self.tree, copy, files, self.work / "checkdb", self.env)
            self.say(f"{relative}: {solve(tree)} rounds of needs and fails")
            program = self.work / "bin" / f"{package.name}-tests"
            self.build("bcov_main.main", program, copy)
            for number, test in enumerate(tree.tests):
                for seed in SEEDS if test.seeded else [None]:
                    self.run_one(program, number, seed, test.name, test.timeout_s)
        finally:
            for path in [*files, copy / "src" / "bcov_main.blood"]:
                path.unlink(missing_ok=True)
            for path, text in {**saved, **removed}.items():
                path.write_text(text, encoding="utf-8")

    def run_one(self, program: Path, number: int, seed: int | None, name: str,
                declared_s: int = 0) -> None:
        argv = [str(program), str(number)] + ([] if seed is None else [str(seed)])
        try:
            result = subprocess.run(argv, cwd=self.tree, env=self.env, capture_output=True,
                                    encoding="utf-8", errors="replace", timeout=limit_s(declared_s))
        except subprocess.TimeoutExpired:
            raise BcovError(f'converted test "{name}" did not end in {limit_s(declared_s)} s') from None
        if result.returncode != 0:
            suffix = "" if seed is None else f" with seed {seed}"
            raise BcovError(f'converted test "{name}"{suffix} failed with exit {result.returncode}:\n'
                            f"{result.stdout}{result.stderr}")

    def measure(self, commands: list[str]) -> dict:
        copy_sources(self.root, self.tree)
        shutil.rmtree(self.work, ignore_errors=True)
        (self.work / "ll").mkdir(parents=True)
        self.hits.touch()
        for package in self.packages:
            self.build_program(package)
        for command in commands:
            argv = shlex.split(command)
            self.say(command)
            if subprocess.run(argv, cwd=self.tree, env=os.environ).returncode != 0:
                raise BcovError(f"command failed: {command}")
        for package in self.packages:
            self.run_tests(package)
        found: list[Block] = []
        for path in sorted((self.work / "ll").glob("*.ll")):
            for block in blocks(path.read_text(encoding="utf-8"), self.names):
                # Blood names files in the copied tree; the report names them in the repository.
                block.file = self.relative(block.file) or block.file
                found.append(block)
        hits = set(self.hits.read_text(encoding="utf-8").split())
        return report(found, hits, self.sources(), self.listed_functions())

    def sources(self) -> dict[str, str]:
        """Repository path -> text, for every file of the packages that counts."""
        result = {}
        for package in self.packages:
            for path in sorted((package / "src").rglob("*.blood")):
                if not path.name.endswith("_tests.blood") and path.name != "build_info.blood":
                    result[path.relative_to(self.root).as_posix()] = path.read_text(encoding="utf-8")
        return result

    def listed_functions(self) -> dict[str, list[str]]:
        """Repository path -> the functions Blood knows in it, built or not."""
        result = {}
        for name in self.sources():
            # From the root with a relative path: another spelling also matches namesake files.
            done = blood(["--db", str(self.work / "mapdb"), "--json", "map", name], self.tree, self.env)
            listed = json.loads(done.stdout) if done.returncode == 0 else None
            if not isinstance(listed, list):
                raise BcovError(f"blood map {name} did not list the file:\n{done.stdout[:600]}{done.stderr}")
            result[name] = [x["name"] for x in listed if x["kind"] == "fn"]
        return result

    def relative(self, path: str) -> str | None:
        full = Path(path) if os.path.isabs(path) else self.tree / path
        for base in (self.tree, self.tree.resolve()):
            if full.is_relative_to(base):
                return full.relative_to(base).as_posix()
        return None


def _function_lines(source: str, name: str) -> tuple[int, list[int]]:
    """Line of `fn name` and the lines of its body that hold code."""
    masked = mask(source, "blood")
    short = re.escape(name.rsplit(".", 1)[-1])
    found = re.search(rf"\bfn\s+(?:\w+\.)?{short}\b", masked)
    if not found:
        raise BcovError(f"cannot find the source of function {name}")
    first = masked.count("\n", 0, found.start()) + 1
    opening = masked.find("{", found.end())
    # `needs { }` and `fails { }` clauses stand before the body.
    while opening >= 0 and re.search(r"(needs|fails)\s*$", masked[:opening]):
        opening = masked.find("{", masked.find("}", opening) + 1)
    depth = 0
    end = len(masked) - 1
    for i in range(opening, len(masked)):
        depth += {"{": 1, "}": -1}.get(masked[i], 0)
        if depth == 0:
            end = i
            break
    body = masked[opening + 1:end].split("\n")
    start = masked.count("\n", 0, opening) + 1
    lines = [start + i for i, text in enumerate(body)
             if text.strip(" \t{}(),") not in ("", "else")]
    return first, lines or [first]


def _derived(source: str, line: int) -> bool:
    """A derived implementation points at its type, not at a `fn`: nobody wrote its branches."""
    for text in mask(source, "blood").split("\n")[max(line - 1, 0):]:
        if re.search(r"\b(?:struct|enum)\b", text):
            return True
        if text.strip() and not text.strip().startswith("@"):
            return False
    return False


def report(found: list[Block], hits: set[str], sources: dict[str, str],
           listed: dict[str, list[str]]) -> dict:
    """Joins blocks and recorded sites into the `bcov/1` report. Copies of one block are one."""
    lines: dict[str, dict[int, bool]] = {name: {} for name in sources}
    branches: dict[str, dict[tuple, bool]] = {name: {} for name in sources}
    functions: dict[str, dict[str, tuple[int, bool]]] = {name: {} for name in sources}
    compiler: dict[str, set[tuple]] = {name: set() for name in sources}
    for block in found:
        name = block.file
        if name not in sources:
            continue
        hit = block.site in hits
        if _derived(sources[name], block.function_line):
            continue
        label = block.site.rsplit(":", 1)[1]
        key = (block.function, label, block.line, block.column)
        _, called = functions[name].get(block.function, (0, False))
        functions[name][block.function] = (block.function_line, called or hit)
        if block.kind == "compiler":
            compiler[name].add(key)
            continue
        for line in block.lines:
            lines[name][line] = lines[name].get(line, False) or hit
        if block.from_:
            branches[name][key] = branches[name].get(key, False) or hit
    for name, names in listed.items():
        for function in names:
            if function not in functions[name]:
                first, body = _function_lines(sources[name], function)
                functions[name][function] = (first, False)
                for line in body:
                    lines[name].setdefault(line, False)
    return {"schema": "bcov/1", "files": [{
        "path": name,
        "lines": {str(n): hit for n, hit in sorted(lines[name].items())},
        "branches": [{"line": k[2], "column": k[3], "taken": taken}
                     for k, taken in sorted(branches[name].items(), key=lambda x: (x[0][2], x[0][3], x[0][:2]))],
        "functions": [{"name": f, "line": line, "called": called}
                      for f, (line, called) in sorted(functions[name].items(), key=lambda x: x[1][0])],
        "compiler_blocks": len(compiler[name]),
    } for name in sorted(sources)]}


def measure(packages: list[Path], commands: tuple[str, ...] = (), verbose: bool = False) -> dict:
    packages = [p.resolve() for p in packages]
    return Run(find_root(packages[0]), packages, verbose).measure(list(commands))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--packages", nargs="+", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--run", action="append", default=[],
                        help="a command run in the copied tree, where the programs are instrumented")
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args(argv)
    for package in args.packages:
        if not (package / "package.blood").is_file():
            print(f"bcov: {package} has no package.blood", file=sys.stderr)
            return 2
    try:
        result = measure(args.packages, args.run, args.verbose)
    except (BcovError, BlockError, ConvertError) as error:
        print(f"bcov: {error}", file=sys.stderr)
        return 1
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
