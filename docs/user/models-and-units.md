# Models and units

What each method computes. Whether a given build reproduces the references is shown on the app's reference page, per
check (gate id such as `M-G05` or `Q-G07`); this page makes no accuracy claim of its own.

## Materials (reduced Lennard-Jones units)

Lengths in `sigma`, energies in `epsilon`, mass `m`, time `tau = sigma sqrt(m / epsilon)`, temperature in
`epsilon / k_B` (with `k_B = 1`), pressure in `epsilon / sigma^3`.

**Pair potential.** `u(r) = 4 epsilon [(sigma/r)^12 - (sigma/r)^6]` for `r < r_c`, else 0, with minimum-image periodic
boundaries. Cutoff modes: `truncate`; `energy_shift` (`u(r) - u(r_c)`); `force_shift`
(`u(r) - u(r_c) - (r - r_c) u'(r_c)`).

**Molecular dynamics** (`md`): velocity Verlet at constant N, V, E. Initial velocities are normal with variance
`T / m`, with the centre-of-mass motion removed if asked. Temperature `2 K / f` with `f = 3N` or `3N - 3`; pressure
`(2 K + W) / (3 V)` with the virial `W`. A run whose total energy deviates by more than 1e-3 (relative) is marked
partial.

**Monte Carlo** (`mc`): Metropolis single-atom moves at constant N, V, T, accepted when `ln u < min(0, -dU / T)`.
The trial step is tuned towards 40% acceptance during warmup when asked. Pressure `N T / V + W / (3 V)`.

**Relaxation** (`relax`): FIRE minimisation in a fixed box (Bitzek et al., 2006). Converged when the largest force is
at most `force_tol` and the energy change per atom at most `energy_tol`.

**Analysis.** Radial distribution `g(r)` from pair histograms normalised by the ideal gas. Mean squared displacement
over all time origins, relative to the centre of mass. The diffusion coefficient is the slope of `MSD = c + 6 D t`
over the fit window, given only when the run has enough frames and the growth is diffusive; otherwise the reason is
shown. Vacancy formation energy `E_f = E_vac(N-1) - ((N-1)/N) E_bulk(N)` from two relaxed runs.

**Uncertainty.** Means of time series come with a block-average standard error and a 95% Student t interval, only
when there are at least five blocks.

**Reference checks** compare with LAMMPS (A. P. Thompson et al., Comput. Phys. Commun. 271, 108171, 2022; version
22 Jul 2025) and the NIST Lennard-Jones fluid reference calculations (NIST Standard Reference Database 173).

## Quantum chemistry (atomic units)

Energies in hartree, lengths in bohr (1 bohr = 0.529177210903 angstrom, CODATA 2018).

**Method** (`scf`): closed-shell restricted Hartree-Fock. Spin-summed density `P = 2 C_occ C_occ^T`, Fock matrix
`F = H + J - K/2`, total energy `E = 1/2 sum_ij P_ij (H_ij + F_ij) + sum_{A<B} Z_A Z_B / R_AB`. Start from the core
Hamiltonian; canonical orthogonalisation drops overlap eigenvalues below the threshold; convergence acceleration by
DIIS (Pulay). Converged when the energy change, the RMS density change and the RMS commutator residual are all below
their tolerances. A run that does not converge is marked nonconverged and has no accepted energy.

**Integrals** over contracted Cartesian Gaussians use the McMurchie-Davidson recurrence (J. Comput. Phys. 26, 218,
1978). Providers: `dense`, `packed`, `direct`.

**Fields** (`field`): electron density, or one orbital, on a regular grid in bohr.

**Basis sets** `sto-3g` and `6-31g` come from the Basis Set Exchange (version 0.12); every export names the basis and
its source. STO-3G: W. J. Hehre, R. F. Stewart, J. A. Pople, J. Chem. Phys. 51, 2657 (1969), and the other references
listed in `packages/domain-core/data/bse/`.

**Reference checks** compare with PySCF 2.15.1 (Q. Sun et al., J. Chem. Phys. 153, 024109, 2020).
