# Limitations

## Size limits

| Limit | Value |
|---|---|
| atoms in a materials structure | 32,768 |
| atoms in a molecule | 64 |
| basis size | 64 atomic orbitals |
| elements in a molecule | H to Ne |
| uploaded file | 64 MiB, lines of at most 4096 bytes, one frame |
| field grid | 128^3 points |
| threads per run | threads = 1 |
| memory of one run | 4096 MiB at most; by default the smaller of 2048 MiB and half the engine's memory |
| run time | one hour |
| points of one study | 64 points |
| queued runs | 64 |
| runs at the same time | 1 (at most 2) |
| files of one export | 10000, and 2 GiB |

## Materials models

- One species, one Lennard-Jones 12-6 pair potential, reduced units: a generic model, not a real material.
- Orthorhombic periodic box only; `cutoff + skin` must not exceed half the shortest side.
- Molecular dynamics is NVE only and Monte Carlo is NVT only. There is no constant-pressure sampling.
- No long-range tail corrections. With the plain truncated potential, the pressure also omits the impulse term of the
  cutoff.
- Monte Carlo moves have no time: no mean squared displacement and no diffusion coefficient.

## Quantum model

- Gas phase, fixed nuclei, nonrelativistic.
- Restricted Hartree-Fock only, closed shells only, without electron correlation.
- Bases `sto-3g` and `6-31g`.
- No gradients, geometry optimisation or excited states.

## The platform

- One local user, no login. Do not expose the port to a network.
- Windows and Linux are not tested on real hardware.
- A run interrupted by a restart or an upgrade is not continued; retry it. Only a cancelled materials run with a
  checkpoint can be resumed.
- Builds from the same source have not been shown to give identical bytes.
