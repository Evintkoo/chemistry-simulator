# Linux

**Not tested on real hardware.**

Install Docker Engine and the Docker Compose plugin (2.39.3 or newer), and git. To run `docker` without `sudo`, add
your user to the `docker` group and log in again; members of that group have root-equivalent access to the machine.

Rootless Docker is untested.

Then follow the [quickstart](quickstart.md). The machine needs 3584 MiB of memory for Docker, 12 GiB free to build
and 2 GiB free to run.
