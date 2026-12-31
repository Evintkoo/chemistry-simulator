import { HelpPage } from "./Help.tsx";

export function Docs() {
  return (
    <HelpPage tab="guide">
      <h2>Your first simulation</h2>
      <ol>
        <li>On Home, press Run live on an example. The real calculation starts on this computer.</li>
        <li>Watch it. Speed changes how fast a live run is shown, never its result.</li>
        <li>Read the chip: only a run marked Accepted gives values you can quote.</li>
        <li>Change the setup and run again. Earlier runs are kept under My simulations.</li>
        <li>Export a run as a ZIP to keep its inputs, results and the way to repeat it.</li>
      </ol>
      <h2>What can be calculated</h2>
      <p>Atoms in a box: Lennard-Jones 12-6 particles in a periodic orthorhombic cell. Molecular dynamics at constant particle
        number, volume and energy (velocity Verlet), Monte Carlo at constant temperature, energy relaxation, the radial
        distribution function, mean squared displacement and vacancy formation energy.</p>
      <p>Molecules: closed-shell restricted Hartree-Fock (RHF) for small molecules in Gaussian basis sets with s and p shells,
        and electron density or orbital values on a grid.</p>
      <h2>Limits</h2>
      <ul>
        <li>Up to 32,768 atoms in a box.</li>
        <li>Up to 64 atomic basis functions in a molecule.</li>
        <li>Uploads up to 64 MiB.</li>
        <li>Field grids up to 128 by 128 by 128 points.</li>
        <li>Every run uses one thread.</li>
      </ul>
      <h2>Methods and units</h2>
      <p>Runs with atoms in a box use Lennard-Jones reduced units: length in sigma, energy in epsilon, mass in particle mass. The potential can
        be truncated, energy shifted or force shifted at the cutoff, and the choice changes energies and forces.</p>
      <p>Molecule runs use atomic units: length in bohr, energy in hartree. 1 bohr is 0.529177210903 angstrom (CODATA 2018). The
        density is summed over both spins and two-electron integrals are written in chemists' order.</p>
      <h2>What the models can and cannot say</h2>
      <p>A result marked partial, invalid or not converged is not an accepted value. There is no constant pressure sampling, no
        real-material potential, no open-shell, correlated or density functional method, and no geometry optimization of molecules.</p>
      <h2>Keyboard</h2>
      <dl>
        <dt>Ctrl or Cmd + Z</dt><dd>Undo in the atom editor</dd>
        <dt>Ctrl or Cmd + Shift + Z, or Ctrl + Y</dt><dd>Redo</dd>
        <dt>Ctrl or Cmd + S</dt><dd>Save the draft now</dd>
        <dt>Arrow keys in the 3D view</dt><dd>Orbit</dd>
        <dt>+ and -</dt><dd>Zoom</dd>
        <dt>[ and ]</dt><dd>Previous and next atom</dd>
        <dt>Escape</dt><dd>Clear the selection or close a dialog</dd>
      </dl>
      <h2>Citations</h2>
      <ul>
        <li>J. E. Jones, Proc. R. Soc. Lond. A 106, 463 (1924).</li>
        <li>L. Verlet, Phys. Rev. 159, 98 (1967).</li>
        <li>N. Metropolis et al., J. Chem. Phys. 21, 1087 (1953).</li>
        <li>C. C. J. Roothaan, Rev. Mod. Phys. 23, 69 (1951).</li>
        <li>L. E. McMurchie and E. R. Davidson, J. Comput. Phys. 26, 218 (1978).</li>
        <li>B. P. Pritchard et al., Basis Set Exchange, J. Chem. Inf. Model. 59, 4814 (2019).</li>
      </ul>
      <h2>Privacy</h2>
      <p>Everything stays on this computer. The app calls no other host.</p>
    </HelpPage>
  );
}
