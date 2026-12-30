# Scientific gates on a real x86-64 laptop

For the owner of an x86-64 laptop. You need Docker and git, nothing else, about 12 GiB of free disk, and time: the
duration has not been measured. You receive a git bundle file of the release commit.

The processor must have AVX2, and it must be a real one: results from emulation are refused.

```sh
git clone bstudio.bundle bstudio
cd bstudio
```

Then the four Docker commands:

```sh
docker compose up -d
docker build -f images/engine.Dockerfile --target gates -t bstudio-gates .
docker run --network none --name gates bstudio-gates
docker cp gates:/out ./amd64-results
```

The third command runs the gates and takes the longest. It exits with an error if a gate fails: copy the results
with the fourth command anyway. Send the whole `amd64-results` folder back.

To clean up afterwards:

```sh
docker compose down -v
```
