# Reference results

The reference page lists checks of the running quantum worker against independent values.

## What is checked, and against what

Each row is one case: a molecule and a basis. The worker computes its total energy, and the difference from the PySCF value for the same
nuclei and basis is the measured number. It must be at most the tolerance, 1e-7 hartree. The row also names the dataset version, the SHA-256
of the reference input, the worker binary and the source.

## Status words

| Status | Meaning |
|---|---|
| Passed | this worker's energy is within the tolerance |
| Failed | it is not |
| Not run | the case was not computed |
| Not run for this worker | the row was measured on another worker binary, so it says nothing about this one |

## What a failed row does

While a row measured on the running worker says "Failed", the app does not let you submit a quantum job, and the server refuses it
("Reference check failed for this worker"). Results of earlier runs stay as they were. The cause has to be found and the reference
results produced again; there is no override.
