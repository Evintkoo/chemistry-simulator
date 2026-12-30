// Pure judges. They import no product package, so they can disagree with it.

export type Lj = { sigma: number; epsilon: number; cutoff: number; mode: "truncate" | "energy_shift" | "force_shift" };

/** Lennard-Jones 12-6 over all minimum-image pairs closer than the cutoff, in an orthorhombic cell. */
export function ljSum(positions: Float64Array, cell: number[], lj: Lj): { energy: number; maxForce: number } {
  const { sigma, epsilon, cutoff, mode } = lj;
  const u = (r: number) => 4 * epsilon * ((sigma / r) ** 12 - (sigma / r) ** 6);
  const du = (r: number) => (-24 * epsilon * (2 * (sigma / r) ** 12 - (sigma / r) ** 6)) / r;
  const force = new Float64Array(positions.length);
  let energy = 0;
  for (let i = 0; i < positions.length; i += 3) {
    for (let j = i + 3; j < positions.length; j += 3) {
      const d = [0, 1, 2].map((a) => {
        const raw = positions[i + a] - positions[j + a];
        return raw - cell[a] * Math.round(raw / cell[a]);
      });
      const r = Math.hypot(d[0], d[1], d[2]);
      if (r >= cutoff) continue;
      let slope = du(r);
      energy += u(r);
      if (mode !== "truncate") energy -= u(cutoff);
      if (mode === "force_shift") {
        energy -= (r - cutoff) * du(cutoff);
        slope -= du(cutoff);
      }
      for (let a = 0; a < 3; a++) {
        const f = (-slope * d[a]) / r;
        force[i + a] += f;
        force[j + a] -= f;
      }
    }
  }
  let maxForce = 0;
  for (let i = 0; i < force.length; i += 3) maxForce = Math.max(maxForce, Math.hypot(force[i], force[i + 1], force[i + 2]));
  return { energy, maxForce };
}

/** Mean squared displacement for lags 0..maxLag over all origins, centre of mass removed per frame. */
export function msd(unwrapped: Float64Array, frames: number, atoms: number, maxLag: number): Float64Array {
  const centred = Float64Array.from(unwrapped);
  for (let f = 0; f < frames; f++) {
    for (let a = 0; a < 3; a++) {
      let sum = 0;
      for (let i = 0; i < atoms; i++) sum += unwrapped[(f * atoms + i) * 3 + a];
      for (let i = 0; i < atoms; i++) centred[(f * atoms + i) * 3 + a] -= sum / atoms;
    }
  }
  const out = new Float64Array(maxLag + 1);
  for (let lag = 0; lag <= maxLag; lag++) {
    let sum = 0;
    for (let t = 0; t < frames - lag; t++) {
      for (let k = 0; k < 3 * atoms; k++) sum += (centred[(t + lag) * atoms * 3 + k] - centred[t * atoms * 3 + k]) ** 2;
    }
    out[lag] = sum / ((frames - lag) * atoms);
  }
  return out;
}

export type EstimateRow = { case: string; memoryMib: number; rssMib: number | null; outputBytes: number; storedBytes: number };

/** Real use must be measured and must not exceed the estimate. */
export function estimateViolations(rows: EstimateRow[]): string[] {
  const out: string[] = [];
  for (const row of rows) {
    if (row.rssMib === null || !(row.rssMib > 1)) out.push(`${row.case}: rss not measured (${row.rssMib})`);
    else if (row.rssMib > row.memoryMib) out.push(`${row.case}: rss ${row.rssMib} MiB above the estimate ${row.memoryMib}`);
    if (!(row.storedBytes > 0)) out.push(`${row.case}: nothing stored`);
    else if (row.storedBytes > row.outputBytes) out.push(`${row.case}: ${row.storedBytes} bytes above the estimate ${row.outputBytes}`);
  }
  return out;
}

/** The smallest of lo + k*step (capped at hi) for which `run` succeeds, taking success as monotonic. */
export async function minimalPassing(run: (bytes: number) => Promise<boolean>, lo: number, hi: number, step: number): Promise<number> {
  if (await run(lo)) throw new Error(`the lower bound ${lo} already passes`);
  if (!(await run(hi))) throw new Error(`the upper bound ${hi} fails`);
  const at = (k: number) => Math.min(hi, lo + k * step);
  let low = 0;
  let high = Math.ceil((hi - lo) / step);
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (await run(at(middle))) high = middle;
    else low = middle;
  }
  return at(high);
}

export type AttemptRow = { id: string; jobId: string; state: string; action: string; definition: string | null };
export type ArtifactRow = { attemptId: string; name: string; sha256: string };
/** `actual` is the digest of the bytes found under the listed digest; null when there is no object. */
export type ObjectRow = { sha256: string; actual: string | null };

const RUN = ["thermo.bsar", "positions.bsar", "images.bsar", "steps.bsar", "checkpoint.bin", "diagnostics.jsonl", "manifest.json"];
const REQUIRED: Record<string, readonly string[]> = {
  md: [...RUN, "velocities_final.bsar"],
  mc: RUN,
  relax: ["relax_trace.bsar", "positions.bsar", "ids.bsar", "diagnostics.jsonl", "manifest.json"],
  "analyze rdf": ["rdf.bsar", "manifest.json"],
  "analyze msd": ["msd.bsar", "manifest.json"],
  "analyze vacancy_formation": ["manifest.json"],
  scf: ["scf_trace.bsar", "coefficients.bsar", "orbital_energies.bsar", "density.bsar", "overlap.bsar", "diagnostics.jsonl", "manifest.json"],
  field: ["field.bsar", "manifest.json"],
};
const LIVE: ReadonlySet<string> = new Set(["queued", "starting", "running", "cancelling", "finalizing"]);

/** The K02 violations: attempts left live, false successes, two successes of one job. */
export function killVerdict(attempts: AttemptRow[], artifacts: ArtifactRow[], objects: ObjectRow[]): string[] {
  const out: string[] = [];
  const found = new Map(objects.map((o) => [o.sha256, o.actual]));
  const succeeded = new Set<string>();
  for (const attempt of attempts) {
    if (LIVE.has(attempt.state)) out.push(`${attempt.id}: left ${attempt.state}`);
    if (attempt.state !== "succeeded") continue;
    if (succeeded.has(attempt.jobId)) out.push(`${attempt.jobId}: two succeeded attempts`);
    succeeded.add(attempt.jobId);
    const own = artifacts.filter((a) => a.attemptId === attempt.id);
    for (const artifact of own) {
      const actual = found.get(artifact.sha256) ?? null;
      if (actual === null) out.push(`${attempt.id}: ${artifact.name} has no object`);
      else if (actual !== artifact.sha256) out.push(`${attempt.id}: ${artifact.name} does not match its digest`);
    }
    const kind = attempt.action === "analyze" ? `analyze ${attempt.definition}` : attempt.action;
    const required = REQUIRED[kind];
    if (required === undefined) out.push(`${attempt.id}: unknown action ${kind}`);
    else for (const name of required) {
      if (!own.some((a) => a.name === name)) out.push(`${attempt.id}: ${name} is not listed`);
    }
  }
  return out;
}

export const KILL_TARGETS = ["worker", "engine", "app", "postgres"] as const;
export type Trial = { target: (typeof KILL_TARGETS)[number]; hitLive: boolean; state: string };

/** The K03 violations: a kill run that did not really hit anything proves nothing. */
export function killRunValid(trials: Trial[]): string[] {
  const out: string[] = [];
  const succeeded = trials.filter((t) => t.state === "succeeded").length;
  if (succeeded < 20) out.push(`only ${succeeded} trials succeeded`);
  if (trials.length - succeeded < 20) out.push(`only ${trials.length - succeeded} trials did not succeed`);
  for (const target of KILL_TARGETS) {
    const hits = trials.filter((t) => t.target === target && t.hitLive).length;
    if (hits < 15) out.push(`only ${hits} live hits of ${target}`);
  }
  return out;
}

/** Every line is a JSON object without a marker; every required event occurs, always with its fields. */
export function logViolations(lines: string[], required: Record<string, string[]>, markers: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  lines.forEach((line, i) => {
    if (line === "") return;
    for (const marker of markers) if (line.includes(marker)) out.push(`line ${i + 1}: holds the marker ${marker}`);
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      entry = null;
    }
    if (typeof entry !== "object" || entry === null) {
      out.push(`line ${i + 1}: not a JSON object`);
      return;
    }
    const event = String((entry as Record<string, unknown>).event);
    seen.add(event);
    for (const field of required[event] ?? []) {
      if (!(field in entry)) out.push(`line ${i + 1}: ${event} lacks ${field}`);
    }
  });
  for (const event of Object.keys(required)) if (!seen.has(event)) out.push(`no ${event} event`);
  return out;
}
