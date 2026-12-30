# macOS

Use Docker Desktop (or another Docker engine with the Compose plugin, version 2.39.3 or newer). `git` comes with the
Xcode command line tools: `xcode-select --install`.

In Docker Desktop, Settings, Resources:

- **Memory**: at least 4 GB. The app refuses to start below 3584 MiB.
- **Disk**: the build needs 12 GiB free inside Docker's disk; running needs at least 2 GiB free.

Run the commands of the [quickstart](quickstart.md) in Terminal. A Mac with Apple silicon builds for arm64; an Intel
Mac needs AVX2.
