# Windows

**Not tested on real hardware.**

Use Docker Desktop with the WSL 2 back end, and git for Windows (or git inside a WSL distribution). Run the commands
of the [quickstart](quickstart.md) in PowerShell or in a WSL shell. In PowerShell, set another port like this:

```sh
$env:BSTUDIO_PORT = "8090"; docker compose up -d
```

The source is stored with LF line endings (`.gitattributes` enforces it); do not convert them.

## More memory for WSL 2

The app refuses to start when Docker has less than 3584 MiB. With the WSL 2 back end the limit is WSL's. Create or
edit `%UserProfile%\.wslconfig`:

```ini
[wsl2]
memory=6GB
```

Then run `wsl --shutdown` and start Docker Desktop again.
