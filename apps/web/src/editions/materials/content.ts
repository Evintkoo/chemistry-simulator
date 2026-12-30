// Text shared by the materials pages and docs/user/materials. No imports: this file is in the initial bundle.

export const limits: readonly string[] = [
  "This model is a single-species Lennard-Jones model in reduced units.",
  "No claim is made about argon, ruby or any real material.",
];

export type TutorialStep = { readonly title: string; readonly body: string; readonly to?: string };

export const tutorial: readonly TutorialStep[] = [
  {
    title: "Create the starter project",
    body: "On the Start page, choose the 256-atom starter. It creates a project with a face-centred cubic lattice of 256 atoms at density 0.8 and opens the designer.",
    to: "/",
  },
  {
    title: "Check the structure",
    body: "Open the structure page of the project. The cell and the positions of all 256 atoms are listed in units of sigma.",
  },
  {
    title: "Run the simulation",
    body: "On the designer page keep the NVE values and choose Run. The run page shows the state and the live metrics until the run has succeeded.",
  },
  {
    title: "Scrub the trajectory",
    body: "Open the Trajectory view and move the frame slider. Each frame is one stored frame; nothing is interpolated.",
  },
  {
    title: "Compute the radial distribution function",
    body: "Open the Results view and choose Compute RDF.",
  },
  {
    title: "Export the run",
    body: "Choose Export on the run page. The ZIP file holds the input, the results and the instructions to replay the run.",
  },
];

export const keyboardHelp: readonly string[] = [
  "Tab and Shift+Tab move between controls.",
  "Enter or Space presses a button; arrow keys move a slider and change a choice.",
  "In the structure editor, Ctrl+S saves, Ctrl+Z undoes and Ctrl+Shift+Z redoes.",
  "In the atom table, Enter selects the focused atom.",
];
