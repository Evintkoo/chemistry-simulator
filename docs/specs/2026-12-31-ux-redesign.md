# UX redesign: one instrument, one place to work

Evint, 2026-12-31: "the image needs to be more realistic, the design needs an expert in UI/UX to readjust the stuff so that this is easy to use." This covers ease of use only; the 3D picture has its own work. Where it differs from `2026-12-30-live-simulation.md` on pages and wording, this wins. The live rules there (pacing never changes a result, verdicts only for stored results) stay.

Method: the app on port 8086, Chromium, 1440x900 and 390x844, light and dark, 31 Dec.

## 1. The ten problems

| # | Sev | Screen, what happened |
|---|---|---|
| 1 | Critical | Run page. Nothing can be changed where you watch. "Change settings" opens another page with **other values**: a run made with temperature 1.4 and 20000 steps opened as 1.2 and 10000 (the form reads the project draft or the defaults, not the run). |
| 2 | Critical | Set up. No control for number of atoms or density. The only way: Home, project card, Structure, Replicas x, y, z, Generate, Commit revision, then back (no link), New experiment, Run live. About 10 actions, 4 unknown words. |
| 3 | Critical | Own molecule (ammonia). Name, edition, Create project, Structure, then Add nucleus 4 times and type 12 coordinates in bohr. The editor is unstyled, draws H blue and O grey (the stage uses red and white), shows a revision UUID and has no way on to a run. |
| 4 | High | Run ends. What you watched disappears: charts gone, colour by speed becomes one blue, legend gone. The curve of temperature or energy is now inside Details. |
| 5 | High | Home is 4,040 px tall at 1440 and 12,600 px at 390: examples, recent runs and about 50 project cards, many with the same name and no settings. Yesterday's run cannot be picked out. |
| 6 | High | Navigation: Start, Jobs, Settings, Documentation, About, plus Reference and Compare runs which appear only after an edition is chosen. The Materials/Quantum switch is a mode that changes the menu. |
| 7 | High | One idea, many words: Project; Run, Job, Attempt, Experiment, Calculation; Recipe, Settings, Template; Structure, Molecule, Revision, Commit; Retry, Resume, Run again. "Succeeded" and "Accepted" show side by side. |
| 8 | High | Compare: a list of about 50 near-identical checkboxes, the button far below it. The result prints every number twice, names runs by UUID, says "Differences: None" after the cards, and draws one chart per run. |
| 9 | Medium | Details: 6 to 8 tabs that repeat each other (Summary = Key numbers), raw names (delta_e, trace_error, "Cutoff mode code 2"), 10-digit cell edges. Bond scan sits inside a water run, disabled, "supports H2 only". |
| 10 | Medium | The stage contradicts itself: "Molecule" is selected while density surfaces show, or the legend lists surfaces that are not drawn. Speed "¼×" never says of what. At 390 px, readouts, legend and toolbar cover about 40% of the picture. |

**Good, must stay:** example cards with real previews and one-click Run live; the large dark stage in both themes; live charts with "Total energy has stayed within 0.002%…"; "What you are seeing" and the reduced-units note; "Waiting its turn" with its two actions; "Passed every check" plus next actions; orbital and density switch on the stage; model limits; delete with a 30-day restore; keyboard control of the stage; queue state always visible; Save picture with caption and validity.

## 2. New structure

### Navigation
A 56 px top bar replaces the 224 px rail; the stage gets the width.

`B-Studio | Home · My simulations · Compare ....... [1 running] [Help] [Preferences]`

At 390: `[Menu] B-Studio ...... [1 running]`. There is no edition switch. The kind of a simulation decides the accent colour (`data-edition` stays). The queue chip links to My simulations, "Running" filter.

### One word per idea (use everywhere: UI, aria labels, errors, help, docs)
| Say | Instead of | Meaning |
|---|---|---|
| Simulation | Project | the named thing you keep; holds runs |
| Run | Job, Attempt, Experiment, Calculation | one calculation |
| Setup | Settings (of a run), Recipe, Template | what a run is made from |
| Atoms / Molecule | Structure, Geometry, Nucleus | the starting arrangement |
| Use these atoms / Use this molecule | Commit revision | |
| Box / Molecule | Edition: Materials / Quantum | kind of simulation |
| Study | Sweep, vacancy study, bond scan | several related runs |
| Stop | Cancel (a run) | state word "Stopped" |
| Continue / Run again | Resume / Retry, Run again | Continue = from the checkpoint |
| Preferences | Settings (app page) | |

API names, types, URLs under `/materials` and `/quantum`, and stored data do not change. Validity words stay as they are. A run shows **one** chip: its validity once stored, otherwise its state (Queued, Starting, Running, Storing, Failed, Stopped).

### Pages
| Page | Route | Merged, moved, removed |
|---|---|---|
| Home | `/` | examples and last 3 runs only; project list moves out |
| My simulations | `/simulations` (new) | project list + project page runs + Jobs. `/jobs` redirects with `?view=runs` |
| Simulation | `/$edition/projects/$pid` | opens the workbench on its newest run (on Set up if none) |
| Set up | `…/experiments/new`, `…/structure` | one workbench; the atom or molecule editor is a drawer of it |
| Run and result | `/$edition/runs/$aid` | the same workbench |
| Compare | `/$edition/compare`; bar link goes to `/compare` | kind chosen on the page |
| Study | `/$edition/studies/$sid` | reached from "Study" on a simulation |
| Help | `/docs` | tabs Guide, Reference checks (both kinds), About |
| Preferences | `/settings` | diagnostics folded |

"Records" of a simulation (atoms revisions, setups with their date, studies, provenance) fold under its ⋯ menu > History, so nothing becomes unreachable.

## 3. The workbench (set up, run, result: one page)

Layout: a title row, the stage, and one **inspector** (360 px) on the right. The inspector always has **Setup** on top. Under it, by state: nothing (new), live charts, or verdict and numbers. The stage, camera and inspector stay mounted when a run starts or ends, or another run is chosen (route replace, no spinner, no jump).

```
1440 px
[B-Studio  Home  My simulations  Compare                 1 running  Help  Prefs]
 Crystal melting ▾   Run 3 of 3 ▾   (Running)            [Study] [Compare] [⋯]
+-------------------------------------------------------+ +---------------------+
| Step 388 of 20000  T 0.758  E -826.6     Live preview | | Setup               |
|                                                       | | Temperature ε/kB    |
|                     3D stage                          | | ──●─────────  [1.4] |
|                                                       | | Density atoms/σ³    |
| legend: speed          [Colour ▾][Reset][Full screen] | | ─────●──────  [0.8] |
|-------------------------------------------------------| | Atoms   [− 256 +]   |
| [Pause] ━━━○────────  Slow Normal Fast Max     [Stop] | | Length Short·Medium |
+-------------------------------------------------------+ | ▸ More settings     |
  600 steps per second                                    | [Run again]         |
                                                          |---------------------|
                                                          | Energy      (chart) |
                                                          | Temperature (chart) |
                                                          | ▸ What you are seeing|
                                                          +---------------------+
390 px: title row (name, chip, ⋯) / stage 56vh: chip top right, one line "Step · T"
top left, legend and view controls behind a "View" button / transport / tabs
[Setup] [Charts or Results] [About] / sticky bottom bar with the primary action.
```

### 3.1 Setup, box (atoms)
Heading "Setup". Each row: label with unit, slider, exact number field, one help line on focus.
- "Temperature (ε/kB)" 0.1 to 5. Help: "Higher is hotter: the atoms start out faster." Chips Cool, Warm, Hot keep their values.
- "Density (atoms per σ³)" 0.05 to 1.1. Help: "Higher packs the atoms into a smaller box."
- "Atoms" stepper over face-centred cubic counts 256, 500, 864, 1372, 2048, 4000 (4n³). Help: "More atoms take longer." Other counts and lattices are in "Edit atoms…".
- "Run length" Short 10,000, Medium 20,000, Long 100,000 steps, plus a field. Monte Carlo says "moves", minimisation "at most … steps".
- "Method" select: "Atoms in motion", "Random moves (Monte Carlo)", "Settle to lowest energy".
- "More settings" (closed): all fields of today's Advanced, then "Edit atoms…" and "Resource estimate" (in MiB and MB, never raw bytes).
- Under the button: "About 33 s at Normal speed." (steps ÷ 600; say "preview time").
- Problems appear beside the field, from `validateRecipe` run on change; the Validate button moves into ⋯ as "Check setup". Example: "The box is too small for the cutoff. Add atoms or lower the density."
- If the atoms were imported or edited by hand, Density and Atoms are read only: "These atoms were edited by hand." Button "Replace with a lattice".

### 3.2 Setup, molecule
- "Molecule" picker: Hydrogen (H₂), Water, Ammonia, Methane, Hydrogen fluoride, "Build or import…". Built-ins are client-side constants. Ammonia, bohr: N 0 0 0; H 1.771 0 -0.720; H -0.886 1.534 -0.720; H -0.886 -1.534 -0.720.
- "Detail" (basis): "Quick (STO-3G)", "Better (6-31G)". Help: "Better is slower and gives a lower energy."
- Two atoms only: "Bond length (Å)" slider.
- "More settings": Charge, Spin multiplicity, convergence, and today's Advanced. Show "10 electrons" beside them.
- "Edit molecule…" drawer: the stage shows the edit live with the same colours and renderer. Rows Element, x, y, z, delete. Unit switch Å (default) or bohr. "Add atom" places it 1 Å from the selected one. Import XYZ: asks units, charge 0 and multiplicity 1 prefilled. Buttons "Undo", "Redo", "Use this molecule". Elements H to Ne: say so.

### 3.3 Changing a value: an honest new run
The engine cannot change a running calculation. As soon as Setup differs from the run on screen:
- Changed rows get a dot and "was 1.4". A note: "Changes apply to a new run. The picture still shows the run with the old values." Link "Undo changes".
- Atoms, density or molecule changed: the stage shows the new start with the badge "Preview, not calculated" and a toggle "Show the run". Temperature and length alone do not change the picture.
- Primary button by state:

| State | Primary | Secondary |
|---|---|---|
| New, or nothing changed on a new simulation | Run | |
| Unchanged, finished | Run again | |
| Changed, finished | Run with changes | |
| Unchanged, running | (none; transport has Stop) | |
| Changed, running | Stop and run with changes | Run after this one |
| Queued | Update queued run (stops it, queues the new one) | Keep |

"Stop and run with changes" says below: "The stopped run is kept as partial." It submits the new run first and stops the old one only once the server has accepted it, so a refused setup leaves the old run going. A run that is stopped or queued never gets a verdict it has not earned. Calls, all existing: `createStructure` (atoms changed), `createRecipe`, `submitJob {live:true}`, `cancelAttempt`, `putDraft`.
Setup is filled from the run's own config, `GET /attempts/:aid/artifacts` `.config` (it serves the attempt's config). No API change. If an unsaved draft differs, offer "Use my unfinished changes". Autosave chip appears only on failure or conflict.

### 3.4 Live
Readouts: Step, Temperature, Total energy (molecule: Iteration, Total energy, Change). Badge "Live preview". Transport: Pause/Resume, progress, speed "Slow · Normal · Fast · Max" with the line "600 steps per second" (values as now: ¼×, 1×, 4×, full), Stop. An example that starts at quarter speed selects Slow. Charts note: "A preview. Only stored results get a verdict." Queued: keep today's "Waiting its turn" panel and wording, with "Stop that run".

### 3.5 Result and replay
Nothing is removed when a run ends. Charts stay, now drawn from stored data, with a playhead tied to the frame slider (click the chart to jump). Colour by speed and the legend stay if the stored frames allow it; otherwise say "Stored frames have no speeds." (request to the rendering work).
Inspector under Setup:
1. Verdict: chip and sentence. Accepted "Passed every check." Partial "Stopped early. Only what was stored before the stop is shown." Not converged "The electrons did not settle. Try more iterations or damping." with button "Change these settings" (opens More settings). Failed "The run failed: {plain reason}." plus the code under "Technical details".
2. Key numbers: at most 4, value ± standard error with unit. Others under "All numbers".
3. Charts.
Actions in the title row: Compare, Export ("Export run (ZIP)"), ⋯ (Rename, Duplicate, History, Delete). Transport: Play, frame slider, speed, "Save picture (PNG)".
Molecule stage switch: "Molecule · Electron density · Highest filled orbital · Lowest empty orbital". The selected one is what is drawn, the legend lists only drawn surfaces, and the live end selects "Electron density". Field and grid options stay under "Surface options".

**Analysis** (replaces Details, closed, below the stage): tabs "Measurements" (RDF and other analyses; SCF table; energies and checks), "Data" (metrics table, CSV, PNG), "Record" (diagnostics, events, provenance, artifacts). Headings use words ("Energy change", "Density error"), the raw key in a tooltip and in CSV.

States: loading keeps the stage frame with "Reading the run…"; lost connection "Reconnecting… the run keeps going." ; no frames "This run stored no picture."; unreadable "Could not read this run." with "Try again".

Engine gone (the heartbeat says no scheduler holds the queue): every page says under the top bar "The engine is not running. New runs wait until it is back.", and a waiting run says the same instead of what it waits for. Both go away by themselves.

## 4. Home

```
1440                                               390
 See atoms move and electrons settle              heading (2 lines)
 Pick one and press Run live. It is calculated    continue row
 on this computer.                                then one card per row, image 16:9,
 [Continue: Crystal melting · Running · Open]     title, Run live, Set up
 Atoms in a box                                   "More examples" after 2 per group
 [card] [card] [card]
 Molecules
 [card] [card] [card]
 Questions you can answer
 [How does energy change with temperature?] [How does energy change with bond length?]
 Recent: 3 rows (name, setup line, chip, when)      All my simulations
```
Primary action: "Run live" on a card; the card's Set up opens the workbench prefilled. The two questions open a prefilled Study (temperature sweep; H₂ bond scan). The Continue row shows only if something is running or finished in the last 24 h. First visit: no Continue, no Recent. Errors: "Could not start this example. {reason}" on the card, with "Try again". While starting, only the pressed button spins: "Starting…".

## 5. My simulations

```
1440
 My simulations                                                  [New simulation ▾]
 [Search…]  All · Box · Molecule    All · Running · Problems    Show: Active ▾   [Select]
 Today
 [img] Crystal melting      Molecular dynamics · 256 atoms · T 1.4   ✓ Accepted  09:42  ⋯
 [img] Water                Electronic structure · STO-3G            ● Running   09:41  ⋯
 Yesterday / Earlier
390: same rows, image, name, setup line, chip; filters behind "Filter".
```
- Primary: open a row. "New simulation": "Atoms in a box", "Molecule" (creates it and opens the workbench with a default setup; name field prefilled, editable).
- A row expands to its runs (run number, setup line, chip, time, Open, Continue, Run again, Stop).
- "Show": Active, Archived, Deleted. ⋯: Rename, Duplicate, Archive, Delete; Restore under Deleted.
- "Select" gives checkboxes and a bar "Archive · Delete · Compare". Delete: "Delete 6 simulations? They can be restored for 30 days." Cleaning up is this flow.
- "Runs" view (`?view=runs`): today's Jobs table with State and Kind filters, queue sentence "1 run at a time. 0 waiting."
- Empty: "No simulations yet. Start one from an example on Home." Search: "Nothing matches “{q}”." Deleted: "Nothing to restore."
- Setup line and picture: from `getProject` and the run's config, read lazily for visible rows. Optional addition if slow: `summary` string on `JobResponse.attempt`. Picture: the kind's preview image until a cheap one exists.
- Naming: an example makes "Crystal melting" (then "Crystal melting 2"), with no date in the name; the date is its own column.

## 6. Compare and Study

```
Compare                                      [Box ▾]
 Runs  (Crystal melting · T 1.4 ✕) (Crystal melting · T 2.0 ✕) [+ Add run]
 What differs     Temperature 1.4 | 2.0        (identical settings ▸ folded)
 Results          Quantity | Run A | Run B | Difference   (4 key rows, "All numbers ▸")
 Charts           one chart per quantity, both runs overlaid, legend names the runs
 [Export comparison]
390: runs as chips, table first column sticky, scrolls sideways; charts stacked.
```
- "Add run": a sheet with search, grouped by simulation, only finished runs of this kind, each with its setup line. Adding the second run compares at once; no Compare button. 2 to 16.
- From a result, "Compare" opens with that run added and the sheet open.
- Runs are labelled "A · T 1.4" (the differing values), never UUIDs.
- Empty: "Choose two or more runs to see what differs." Refused: "These runs use different models. Compare anyway?" (today's "Allow model differences"). Statistical internals (blocks, autocorrelation length) live under "All numbers".

**Study.** "Study" on a simulation opens a sheet: "Vary temperature or density" (chips of values, "Seeds"; shows "4 runs"), "Remove one atom" (vacancy), "Bond length scan (H₂ only)" (shown only for H₂). Button "Start {n} runs". Page: title, progress "3 of 4 runs done", the curve first (energy against the varied value, with error bars), then the table of runs with Open. Failed points are marked on the table and left out of the curve: "1 run failed; its point is missing."

## 7. Help and Preferences
Help `/docs`: Guide (the tutorial steps, rewritten to the new words), "What the models can and cannot say" (limits), Reference checks, example input files, About and version. Stage keys listed under "Keyboard". Preferences `/settings`: Theme (System default, Light, Dark), Number format, Storage, "Deleted simulations are removed after 30 days, with exports and comparisons that use them.", and Diagnostics folded ("Choose runs to include…", "Download diagnostics", "Download log").

## 8. Visual system
Character: a bench instrument. The stage is the one bold thing; chrome is flat and quiet. No new fonts, no gradients on chrome, no capitals labels.
- Type (system stack, `tabular-nums` for all numbers): 12 help and axis, 13 dense rows and labels (new), 14 body, 16 section heading (600), 20 page title (650, was 28), 28 Home heading only. Line height 1.5 text, 1.2 headings. Page titles never wrap past 2 lines.
- Space: the 4 px scale as is. Inspector padding 16, row gap 12, section gap 24 with a 1 px divider.
- Colour roles: keep every value in `tokens.json`. Accent only on the primary button, selection, focus, chart series 1. Verdicts use success, warning, danger with an icon and a word, never colour alone. Charts: series colours distinct in both themes plus dash patterns.
- Elevation: 0 page and inspector (no cards inside it, dividers only), 1 lists and tables, 2 stage, sheets and menus. Radius 4 inputs inside dense rows, 8 controls, 12 stage and sheets.
- Targets: 32 px desktop, 44 px on coarse pointers (today "Details" and "Events" are 21 px).
- Motion: 120 ms for hover and selection, 220 ms for drawers and for a changed value's dot. No entrance animations. Reduced motion: none.
- `packages/ui` new: `TopBar`, `Inspector` (sections), `SliderField` (label, unit, slider, number, help, error, changed/was), `Stepper`, `StatusChip` (replaces `RunStatus` + `ValidityBadge` side by side), `Sheet`, `Menu`, `SimulationRow`, `FilterBar`. Change: `ShellNav`, `WorkbenchShell`, `StageLayout` (phone overlays behind "View"), `TransportBar` (speed line), `MetricValue` (compact, ± error).
- `design-tokens`: add `--type-13`, `--topbar: 56px`, `--inspector-width: 360px`, `--target: 32px/44px`; remove `--nav-width`.

## 9. Keyboard and screen reader (keep, and extend)
Skip link; focus moves to `main` on a page change, but **not** when a run starts or ends inside the workbench (focus stays on the pressed control). Stage keys (arrows, + -, brackets, F) stay. Radio groups for speed and Show; slider for frames. One `role="status"` for the run state; announce "Run finished: passed every check"; never announce every frame. Sliders always have a number field. Sheets and drawers are modal dialogs: Escape closes, focus returns. Tables keep captions; charts keep a text summary and CSV. Contrast: text 4.5:1, controls and chart lines 3:1, in both themes and on the dark stage.

## 10. Work items
Rules: A owns `packages/design-tokens`, `packages/ui`, `apps/web/src/app`, `routes/{projects,jobs,settings,public}`, `features/{projects,jobs,settings}`. B owns `routes/edition`, `editions/**`, `features/{live,results,drafts,comparison,structure,export}`. B does not edit `packages/ui`; A ships `SliderField`, `Stepper`, `Inspector`, `StatusChip`, `Sheet`, `Menu` first, as props-only components. `packages/ui-science/src/stage`, `templates.css` and `organisms.css` had uncommitted rendering work on 31 Dec: A starts after it lands. Each item updates its unit and e2e tests to the new words; "done" includes `pnpm` lint, typecheck and tests green, and a look at 1440 and 390, light and dark.

**Developer B (most value)**
1. Setup beside the stage (box), filled from the run's config, with the table of 3.3. Check: from a running 256-atom run, set temperature 2 and atoms 500, press "Stop and run with changes": URL changes, camera does not, new run's config has both values, old run is Partial.
2. Result keeps charts, colour and legend; fix problem 10. Check: at run end no panel vanishes; selected Show option equals the drawn surfaces.
3. Molecule setup, picker and "Edit molecule" drawer. Check: ammonia from Home in 3 clicks to moving cloud.
4. One workbench for Set up and Run; "Analysis" tabs. Check: every function of today's tabs is reachable; no raw key in a heading.
5. Compare. Check: two runs compared in 3 clicks from a result; no UUID on screen.
6. Study sheet and page. Check: a temperature sweep from Home shows a curve.

**Developer A**
1. Tokens and new components with stories and axe tests. Check: stories pass in both themes.
2. Top bar, routes, words in shell and Home. Check: no "Job", "Project", "Experiment" or "Recipe" in visible text (grep the e2e snapshots).
3. My simulations with filters, bulk delete and restore, runs view, `/jobs` redirect. Check: yesterday's run found in 2 clicks; 6 simulations deleted in 4.
4. Home. Check: under 2 screens at 1440 with 50 simulations stored; first run still moves within 3 s.
5. Help and Preferences. Check: reference checks, tutorial, diagnostics, About all reachable.
6. Phone and accessibility pass on A's pages. Check: no target under 44 px on touch; axe clean.

## 11. Not checked
A failed run, a conflict or lost connection, a finished study, vacancy and relaxation views, import of a file, export download, 768 and 1280 px, a screen reader, Safari and Firefox, 3D speed (software WebGL only).
