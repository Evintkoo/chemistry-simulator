import { describe, expect, test } from "vitest";
import {
  estimateViolations, killRunValid, killVerdict, ljSum, logViolations, minimalPassing, msd,
  type ArtifactRow, type AttemptRow, type ObjectRow, type Trial,
} from "../helpers/judge.ts";

const lj = { sigma: 1, epsilon: 1, cutoff: 2.5 };
// Two atoms 1.5 sigma apart across the periodic boundary of a box of 10.
const pair = Float64Array.of(0.5, 0, 0, 9, 0, 0);
const box = [10, 10, 10];

describe("ljSum", () => {
  test("force shifted pair at 1.5 sigma", () => {
    const { energy, maxForce } = ljSum(pair, box, { ...lj, mode: "force_shift" });
    expect(energy).toBeCloseTo(-0.2650202256897747, 14);
    expect(maxForce).toBeCloseTo(1.1190293535933555, 14);
  });
  test("energy shifted and truncated", () => {
    expect(ljSum(pair, box, { ...lj, mode: "energy_shift" }).energy).toBeCloseTo(-0.30401970314257465, 14);
    expect(ljSum(pair, box, { ...lj, mode: "truncate" }).energy).toBeCloseTo(-0.3203365942785747, 14);
    expect(ljSum(pair, box, { ...lj, mode: "truncate" }).maxForce).toBeCloseTo(1.1580288310461557, 14);
  });
  test("a pair at the cutoff does not count", () => {
    expect(ljSum(Float64Array.of(0, 0, 0, 2.5, 0, 0), box, { ...lj, mode: "truncate" })).toEqual({ energy: 0, maxForce: 0 });
  });
});

test("msd removes the centre of mass and averages all origins", () => {
  // Atom 0 moves by (1,0,0) per frame, atom 1 rests, so each moves 0.5 against the centre of mass.
  const unwrapped = Float64Array.of(0, 0, 0, 3, 0, 0, 1, 0, 0, 3, 0, 0, 2, 0, 0, 3, 0, 0);
  expect([...msd(unwrapped, 3, 2, 2)]).toEqual([0, 0.25, 1]);
});

test("estimateViolations", () => {
  const good = { case: "good", memoryMib: 100, rssMib: 100, outputBytes: 10, storedBytes: 10 };
  expect(estimateViolations([good])).toEqual([]);
  expect(estimateViolations([{ ...good, rssMib: 101 }])).toEqual(["good: rss 101 MiB above the estimate 100"]);
  expect(estimateViolations([{ ...good, rssMib: null }])).toEqual(["good: rss not measured (null)"]);
  expect(estimateViolations([{ ...good, rssMib: 1 }])).toEqual(["good: rss not measured (1)"]);
  expect(estimateViolations([{ ...good, storedBytes: 0 }])).toEqual(["good: nothing stored"]);
  expect(estimateViolations([{ ...good, storedBytes: 11 }])).toEqual(["good: 11 bytes above the estimate 10"]);
});

describe("minimalPassing", () => {
  const from = (limit: number) => (bytes: number) => Promise.resolve(bytes >= limit);
  test("finds the first passing step", async () => {
    await expect(minimalPassing(from(640), 16, 2048, 16)).resolves.toBe(640);
    await expect(minimalPassing(from(641), 16, 2048, 16)).resolves.toBe(656);
  });
  test("needs a real lower and upper bound", async () => {
    await expect(minimalPassing(from(0), 16, 2048, 16)).rejects.toThrow("lower bound 16 already passes");
    await expect(minimalPassing(from(4096), 16, 2048, 16)).rejects.toThrow("upper bound 2048 fails");
  });
});

describe("killVerdict", () => {
  const scfFiles = ["scf_trace.bsar", "coefficients.bsar", "orbital_energies.bsar", "density.bsar", "overlap.bsar",
    "diagnostics.jsonl", "manifest.json"];
  const attempt: AttemptRow = { id: "a1", jobId: "j1", state: "succeeded", action: "scf", definition: null };
  const artifacts: ArtifactRow[] = scfFiles.map((name) => ({ attemptId: "a1", name, sha256: name }));
  const objects: ObjectRow[] = scfFiles.map((name) => ({ sha256: name, actual: name }));

  test("a true success has no violation", () => {
    expect(killVerdict([attempt, { ...attempt, id: "a2", state: "interrupted" }], artifacts, objects)).toEqual([]);
  });
  test("a live attempt", () => {
    expect(killVerdict([{ ...attempt, state: "finalizing" }], artifacts, objects)).toEqual(["a1: left finalizing"]);
  });
  test("a missing object and a wrong hash", () => {
    const damaged = objects.map((o, i) => (i === 0 ? { ...o, actual: null } : i === 1 ? { ...o, actual: "other" } : o));
    expect(killVerdict([attempt], artifacts, damaged)).toEqual([
      "a1: scf_trace.bsar has no object",
      "a1: coefficients.bsar does not match its digest",
    ]);
  });
  test("an unlisted required artifact", () => {
    expect(killVerdict([attempt], artifacts.filter((a) => a.name !== "density.bsar"), objects))
      .toEqual(["a1: density.bsar is not listed"]);
  });
  test("two successes of one job", () => {
    const second = { ...attempt, id: "a2" };
    const both = [...artifacts, ...artifacts.map((a) => ({ ...a, attemptId: "a2" }))];
    expect(killVerdict([attempt, second], both, objects)).toEqual(["j1: two succeeded attempts"]);
  });
});

test("killRunValid", () => {
  const trials = (succeeded: number, engineHits: number): Trial[] =>
    Array.from({ length: 100 }, (_, i) => ({
      target: (["worker", "engine", "app", "postgres"] as const)[i % 4],
      hitLive: i % 4 !== 1 || Math.floor(i / 4) < engineHits,
      state: i < succeeded ? "succeeded" : "interrupted",
    }));
  expect(killRunValid(trials(20, 15))).toEqual([]);
  expect(killRunValid(trials(19, 15))).toEqual(["only 19 trials succeeded"]);
  expect(killRunValid(trials(81, 15))).toEqual(["only 19 trials did not succeed"]);
  expect(killRunValid(trials(20, 14))).toEqual(["only 14 live hits of engine"]);
});

test("logViolations", () => {
  const required = { sse_open: ["replayed"] };
  const good = '{"event":"sse_open","replayed":0}';
  expect(logViolations([good, ""], required, ["MARKER"])).toEqual([]);
  expect(logViolations([], required, [])).toEqual(["no sse_open event"]);
  expect(logViolations([good, '{"event":"sse_open"}'], required, [])).toEqual(["line 2: sse_open lacks replayed"]);
  expect(logViolations([good, "plain text"], required, [])).toEqual(["line 2: not a JSON object"]);
  expect(logViolations([good, '{"event":"x","name":"MARKER-1"}'], required, ["MARKER"]))
    .toEqual(["line 2: holds the marker MARKER"]);
});
