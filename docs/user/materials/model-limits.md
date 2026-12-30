# Model limits

This model is a single-species Lennard-Jones model in reduced units.

No claim is made about argon, ruby or any real material.

## What this means

- Lengths are in sigma, energies in epsilon, temperatures in epsilon/k_B, pressures in epsilon/sigma^3 and times in tau.
- One species only. No covalent bonds are computed or drawn.
- A Monte Carlo run has moves, not time. It shows no velocity, momentum, kinetic energy, mean squared displacement or diffusion coefficient.
- With the truncate cutoff, the pressure omits the cutoff impulse term. The run lists this limitation.
- A run whose total energy drifts too far is marked Partial. Partial, invalid and nonconverged runs are left out of studies, comparisons and analyses.
- A diffusion coefficient is given only for at least 100 evenly spaced frames whose mean squared displacement grows linearly. Otherwise the view says why it is not available.
- Each run shows the limitations of its own result file next to these.
