# Reference checks

The Reference page shows the verification results loaded into the server: for each row the gate, the dataset version, the status in words, the measured value, the tolerance, the source and the hash of the input.

- `measured` is the worst error divided by the error allowed, so 1 is the limit.
- "Passed" and "Failed" apply to the worker that is running now. A row measured with another worker reads "Not run for this worker".
- "Not run" means the check has no result. It is never shown as passed.
- While a row for the running worker reads "Failed", new runs cannot be submitted.

## Two particles

The page offers `two-particle.extxyz` and `two-particle.json`. Import the structure, then run the relaxation the JSON file describes. Two Lennard-Jones atoms with a truncated cutoff of 2.5 settle at a separation of 2^(1/6) sigma with a potential energy of -epsilon.

## Starter inputs

`starter-nve.json` and `starter-mc.json` are the settings of the 256-atom tutorial.
