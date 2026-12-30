# Model limits

B-QChem computes gas-phase molecules with fixed nuclei, without relativistic effects, by closed-shell restricted Hartree-Fock (RHF) in a
finite STO-3G or 6-31G basis, without electron correlation. It supports the elements H to Ne and at most 64 basis functions.

What this means for reading a result:

- An energy belongs to its method and basis. Two runs with different bases are two different models; their difference is not a numerical error.
- A finite basis puts the energy above the complete-basis value.
- Without electron correlation, bond breaking is described poorly: a stretched H2 curve does not approach two hydrogen atoms.
- The overall sign of an orbital is arbitrary. Only the sign change between its lobes has a meaning.
- A run that did not converge has no total energy, no orbital table and no fields.
- Lines drawn between nuclei are a display guess; no bond order is computed.
