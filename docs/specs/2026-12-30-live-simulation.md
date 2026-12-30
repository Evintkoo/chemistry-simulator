# Live simulation and visual redesign

Evint, 2026-12-30: "why we dont have visual rendering and engine stuff, 3d stuff please do everything until everything is ready, and then the run need to be a live simulation" and "the design is so bad, it needs to be adjusted, do it better". This spec wins over plans 05, 07 and 08 where they differ. Code first, no push.

## What a person sees
1. **Home** is a gallery of examples with real 3D previews. One click on "Run live" opens a running simulation. No form in between.
2. **Run page** is a full-size 3D stage. Atoms move while the engine calculates. Over the stage: step, time, temperature, energy; live charts beside it; pause, resume, speed, full speed and cancel below it. When the run ends, the same stage becomes the replay with its scrubber: no tab to find, no page change.
3. **Quantum run**: the molecule with bonds; the electron cloud changes shape at every SCF iteration while the energy curve drops to convergence. Afterwards the same stage shows density and orbitals.
4. **Designer**: the structure in 3D on the stage, a short panel of the settings that matter with plain words and units, everything else under "Advanced".

The live view is the real calculation, never an animation made up by the browser. It is labelled "Live preview"; only stored results carry a verdict.

## Rules
- Pacing never changes the result: every scientific artifact is byte-identical at any speed, paused or not, watched or not.
- Live data is temporary: not an artifact, not in the database, not in hashes, exports or backups.
- Nobody watching for 10 s (2 s when another run is waiting), or paused for 10 min: the run goes on at full speed. A closed tab never blocks the queue.
- Sweeps, studies and analyses run at full speed. A failure in the live path never fails a run.

## L1. Worker
`<engine> worker --in DIR --out DIR [--live DIR]`. Without `--live` nothing changes. An engine that supports it lists the feature `live` in its capabilities.

Control file `<in>/live.json`, replaced atomically by the scheduler, read by the worker at most every 100 ms (every 50 ms while paused; it also polls `cancel` then):
`{"v":1,"paused":false,"steps_per_second":600}`; `steps_per_second` 0 means full speed. Missing or invalid: full speed, not paused. A "step" is an MD step, one MC sweep (N moves), a minimiser step, or one SCF iteration. The worker sleeps in short pieces (at most 50 ms).

Frame file `<live>/frame.bin`, written as `frame.tmp` and renamed, at most 30 per second (15 above 8,000 atoms), the newest replaces the last; also the first and the last state. Write errors are ignored.

## L2. Frame format (`BSLV`, little endian)
`"BSLV"`, u32 version 1, u32 header length H, H bytes of UTF-8 JSON (padded with spaces so that 12 + H is a multiple of 8), then the payload arrays one after another as f32, C order. At most 2 MiB.
Header: `{seq, kind, action, step, total, values, arrays:[{name, shape}], ...}`
- `kind:"atoms"` (md, mc, relax): `time` (md), `cell:[x,y,z]`, arrays `positions` [N,3] wrapped in the cell, and `scalar` [N] with `scalar_name` `speed` (md), `energy` (mc) or `force` (relax). `values`: `temperature, potential, kinetic, total, pressure` as far as the action has them, per run and not per atom; mc adds `acceptance`; relax adds `max_force`.
- `kind:"density"` (scf): `atoms:[{z, xyz_bohr}]`, `origin`, `spacing`, array `density` [nx,ny,nz], each at most 40, covering the nuclei plus 4 bohr. `step` is the iteration. `values`: `e_total, delta_e, residual`.

## L3. Scheduler and API
- Scheduler: `<attempt>/live` belongs to the slot user, mode 0700, and is not part of `out`. While the worker runs it copies a new valid frame (regular file, not a link, size and header checked) to `/data/live/<attemptId>.bin` by rename, and writes `<in>/live.json` from `/data/live/<attemptId>.control.json`, applying the watch and pause rules: full speed when nobody has watched for 10 s — 2 s while any run is queued — or when the run has been paused for 10 min. A run that somebody watches and has paused keeps its 10 minutes, queue or not. After the run and at start-up it removes live files. `purge`, `sweep` and backup ignore `/data/live`.
- `POST .../jobs` takes an optional `live: true` (outside the recipe and its hash): the control file is created before the job is visible, with the default speed. `retry` and `resume` take the same, in an optional body `{live?}`.
- Every `AttemptSnapshot` has `live`: the attempt was queued as a live run.
- A queued attempt's snapshot has `waitingFor` `{attemptId, jobId, projectId, projectName, edition, action, state, paused}` while another run occupies the scheduler: the paused one if there is one, else the oldest started.
- `GET /api/v1/attempts/:id/live`: `application/octet-stream`, a stream of messages: u32 length and one frame, newest first and only when `seq` changed; a length of 0 is a heartbeat every 2 s. It waits while the run is queued. At most 4 streams at once, one frame buffered per stream. An open stream counts as watching.
  A message is one of four things, told apart by the length and the first byte:
  - length 0: heartbeat;
  - length `0xFFFFFFFF`, nothing after it: **end** — the run is final and its last frame has been sent. The stream then closes. A stream that closes or breaks without it is a lost connection: reconnect (the server aborts it on shutdown; while it cannot read the run's state it keeps the stream and tries again);
  - a payload starting with `{`: the control state `{live, paused, stepsPerSecond}` as in force now, sent first and again whenever it changes;
  - any other payload: one frame (`BSLV`).
- `PUT /api/v1/attempts/:id/live-control` `{paused, stepsPerSecond}` (0, or 0.01 to 1,000,000) -> 204; 409 when the run is final. Usual Host and Origin guard.
- `GET /api/v1/attempts/:id/live-control` -> `{live, paused, stepsPerSecond}`: what holds now, not what was asked last — after the watch or pause rule resumed a run it says full speed, not paused. `live` is false for a run without a live picture (not submitted live, engine without `live`, or final); the other two are then `false` and 0.
- The wall limit does not count while the run is paused, or while it is paced and the step in its frames advanced within the last 10 s. A live run ends after 12 hours whatever its state.
- Types in `packages/contracts/src/api.ts`: `LiveControl`, `LiveControlState`, `LIVE_END`, `LiveHeader` (union by `kind`), `SubmitJobRequest.live?`.
- Default speeds: md 600 steps/s, mc 30 sweeps/s, relax 20 steps/s, scf 1.5 iterations/s.

## L4. Browser
- `packages/web-client`: `watchLive(attemptId, onFrame, onState)` over `fetch` with reconnect, `decodeLive(bytes)`, `setLiveControl(...)`.
- `packages/ui-science`: `SimulationStage` (props: `frame | trajectory frame | structure | molecule | density`, `colorBy`, `style`, `overlay`, `captureRef`). It draws at 60 fps between frames by moving atoms along the shortest path in the periodic cell, and jumps when a gap is too large. 10,000 atoms at 60 fps on a normal laptop. A 2D fallback without WebGL. Respects "reduce motion".
- Look: lit spheres with soft shadow or ambient occlusion, depth fade, a thin cell frame, bonds for molecules, colour by speed, energy, force or species with a legend, smooth translucent density surfaces, slow orbit when idle, full screen.

## L5. Design direction
A precise scientific instrument, not an office form. The stage is dark in both themes and always the largest thing on the screen; panels are quiet and compact beside it. One accent colour per edition. A real type scale, numbers in tabular figures, consistent 4 px spacing. Buttons sized to their text, never full width. Plain words first ("Temperature", "How long to run"), symbols and units second. Every page answers: what am I looking at, is it good, what can I do next. Empty and error states say what to do. Keyboard and screen reader use stay as they are now; contrast at least AA. Checked by eye at 1440x900, 1280, 768 and 390 px, in light and dark.

## Done when
From a cold start, one click on Home shows moving atoms within 3 s, live; the same for the electron cloud of water; pause and speed react within 0.3 s; the result is byte-identical to an unwatched run; Evint sees it at http://localhost:8080.
