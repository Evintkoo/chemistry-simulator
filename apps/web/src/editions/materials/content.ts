// Text shared by the materials pages and docs/user/materials. No imports: this file is in the initial bundle.

export const limits: readonly string[] = [
  "This model is a single-species Lennard-Jones model in reduced units.",
  "No claim is made about argon, ruby or any real material.",
];

export type TutorialStep = { readonly title: string; readonly body: string; readonly to?: string };

export const tutorial: readonly TutorialStep[] = [
  {
    title: "Create the starter project",
    body: "On the Home page, press Set up on the crystal card, “Crystal melting into a liquid”. It creates a simulation with a face-centered cubic lattice of 256 atoms at density 0.8 and opens the designer.",
    to: "/",
  },
  {
    title: "Check the structure",
    body: "Open the atoms of the simulation (My simulations, the simulation’s name, Atoms). The cell and the positions of all 256 atoms are listed in units of σ.",
  },
  {
    title: "Run the simulation",
    body: "On the setup page (the simulation’s Set up a run link) keep the values and choose Run live. The atoms move while the engine calculates; you can pause or change the speed.",
  },
  {
    title: "Scrub the trajectory",
    body: "When the run ends, drag the slider under the picture. Each position is one stored frame. The Trajectory view under Analysis adds measurements.",
  },
  {
    title: "Compute the radial distribution function",
    body: "Under Analysis, open the Results view and choose Compute RDF.",
  },
  {
    title: "Export the run",
    body: "On the run page, choose Export beside the name. The ZIP file holds the input, the results and the instructions to replay the run.",
  },
];

export const keyboardHelp: readonly string[] = [
  "Tab and Shift+Tab move between controls.",
  "Enter or Space presses a button; arrow keys move a slider and change a choice.",
  "In the structure editor, Ctrl+S saves, Ctrl+Z undoes and Ctrl+Shift+Z redoes.",
  "In the atom table, Enter selects the focused atom.",
];
