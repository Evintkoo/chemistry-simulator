// The real blood-probe binary (tools/build.py blood-probe, or BLOOD_PROBE) behind the real host.
import assert from "node:assert/strict";
import { validateContract } from "@bstudio/contracts";
import { canonicalize, decodeBsar, sha256Hex, type Sha256Hex } from "@bstudio/domain-core";
import { classify, type ProbeRun, readStored, runProbe, verifyAndStore } from "./run_probe.ts";

const repo = new URL("../../../", import.meta.url).pathname;
const arch = Deno.build.arch === "aarch64" ? "arm64" : "amd64";
const os = Deno.build.os === "darwin" ? "macos" : Deno.build.os;
const binary = Deno.env.get("BLOOD_PROBE") ?? `${repo}dist/bin/${os}-${arch}/blood-probe`;
const encoder = new TextEncoder();

const config = (changes: Record<string, unknown> = {}) => ({
  schema_version: "1.0",
  edition: "probe",
  action: "lj_pair",
  units: "lj_reduced",
  seed: 1,
  model: { sigma: 1.0, epsilon: 1.0, cutoff: 2.5, cutoff_mode: "force_shift" },
  positions: [[0, 0, 0], [0.9, -0.8, 0.6]],
  hold_ms: 0,
  finish: "succeeded",
  extra_artifact_bytes: 0,
  ...changes,
});

/** The force-shifted pair, evaluated here (FR-1.8). */
function analytic(positions: number[][]): { energy: number; forces: number[] } {
  const d = positions[0]!.map((x, k) => x - positions[1]![k]!);
  const r = Math.hypot(...d);
  const u = (x: number) => 4 * (x ** -12 - x ** -6);
  const du = (x: number) => -24 * (2 * x ** -12 - x ** -6) / x;
  const rc = 2.5;
  const on0 = d.map((x) => -(du(r) - du(rc)) * x / r);
  return { energy: u(r) - u(rc) - (r - rc) * du(rc), forces: [...on0, ...on0.map((f) => -f)] };
}

function close(got: number, want: number): void {
  const limit = want === 0 ? 1e-15 : 1e-12 * Math.abs(want);
  assert.ok(Math.abs(got - want) <= limit, `${got} != ${want}`);
}

async function withStore(body: (storeDir: string) => Promise<void>): Promise<void> {
  const storeDir = await Deno.makeTempDir({ prefix: "bstudio-store-" });
  try {
    await body(storeDir);
  } finally {
    await Deno.remove(storeDir, { recursive: true });
  }
}

async function run(changes: Record<string, unknown>, storeDir: string, timeoutMs = 30000): Promise<ProbeRun> {
  const bytes = encoder.encode(JSON.stringify(config(changes)));
  const result = await runProbe({ binary, config: bytes, storeDir, timeoutMs });
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

async function stored(run: ProbeRun, name: string, storeDir: string): Promise<Uint8Array> {
  const entry = run.stored.find((s) => s.name === name);
  assert.ok(entry, `${name} was not stored`);
  const data = await readStored(storeDir, entry.sha256, "attempt-1");
  assert.ok(data.ok, JSON.stringify(data));
  return data.value;
}

/** Runs the binary directly on a config and leaves its output directory for the caller. */
async function rawRun(root: string, stdin: (digest: string) => string, args?: string[]): Promise<{ lines: string[]; code: number }> {
  await Deno.mkdir(`${root}/in`);
  await Deno.mkdir(`${root}/out`);
  const bytes = encoder.encode(JSON.stringify(config()));
  await Deno.writeFile(`${root}/in/config.json`, bytes);
  const child = new Deno.Command(binary, {
    args: args ?? ["worker", "--in", `${root}/in`, "--out", `${root}/out`],
    stdin: "piped",
    stdout: "piped",
  }).spawn();
  const writer = child.stdin.getWriter();
  await writer.write(encoder.encode(stdin(await sha256Hex(bytes))));
  await writer.close();
  const done = await child.output();
  return { lines: new TextDecoder().decode(done.stdout).split("\n").filter((l) => l !== ""), code: done.code };
}

const runLine = (digest: string) =>
  JSON.stringify({
    protocol: "1.0", type: "request", request_id: "r2", action: "run", job_id: "j", attempt_id: "a",
    config_ref: "config.json", config_sha256: digest, inputs: [], memory_budget_mib: 64,
  }) + "\n";

Deno.test("stored_forces_decode_to_analytic_values", () =>
  withStore(async (storeDir) => {
    const done = await run({}, storeDir);
    assert.equal(done.outcome, "succeeded");
    const forces = decodeBsar(await stored(done, "forces", storeDir));
    assert.ok(forces.ok);
    assert.deepEqual(forces.value.header.shape, [2, 3]);
    const want = analytic(config().positions);
    assert.equal(forces.value.data.length, 6);
    want.forces.forEach((f, i) => close(forces.value.data[i]!, f));
    const manifest = JSON.parse(new TextDecoder().decode(await stored(done, "manifest", storeDir)));
    close(manifest.summary.energy_total.value, want.energy);
  }));

Deno.test("stored_names_are_exact", () =>
  withStore(async (storeDir) => {
    const done = await run({}, storeDir);
    assert.deepEqual(done.stored.map((s) => s.name).sort(), ["checkpoint", "diagnostics", "forces", "manifest", "positions"]);
    for (const entry of done.stored) {
      assert.equal(entry.path, `${storeDir}/objects/${entry.sha256.slice(0, 2)}/${entry.sha256}`);
      assert.equal((await Deno.stat(entry.path)).size, entry.bytes);
    }
  }));

Deno.test("event_lines_and_manifest_are_schema_valid", () =>
  withStore(async (storeDir) => {
    assert.deepEqual(validateContract("probe-config", config()), { ok: true });
    const root = await Deno.makeTempDir();
    try {
      const { lines, code } = await rawRun(root, runLine);
      assert.equal(code, 0);
      const parsed = lines.map((l) => JSON.parse(l));
      for (const line of parsed) assert.deepEqual(validateContract("protocol", line), { ok: true });
      for (const kind of ["phase", "metrics"]) assert.ok(parsed.some((l) => l.kind === kind), kind);
      assert.equal(parsed.at(-1).type, "terminal");
    } finally {
      await Deno.remove(root, { recursive: true });
    }
    const done = await run({}, storeDir);
    const manifest = JSON.parse(new TextDecoder().decode(await stored(done, "manifest", storeDir)));
    assert.deepEqual(validateContract("manifest", manifest), { ok: true });
    for (const name of ["positions", "forces"]) assert.ok(decodeBsar(await stored(done, name, storeDir)).ok, name);
  }));

Deno.test("capabilities_reply_is_valid", async () => {
  const root = await Deno.makeTempDir();
  try {
    const line = JSON.stringify({ protocol: "1.0", type: "request", request_id: "r1", action: "capabilities" }) + "\n";
    const { lines, code } = await rawRun(root, () => line);
    assert.equal(code, 0);
    assert.equal(lines.length, 1);
    const reply = JSON.parse(lines[0]!);
    assert.deepEqual(validateContract("protocol", reply), { ok: true });
    assert.deepEqual(reply.features, ["md", "mc", "relax", "analyze", "resume", "scf", "field"]);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

const endings: [string, Record<string, unknown>, ProbeRun["outcome"], string | null, number, number][] = [
  ["failed_has_code_and_stores_nothing", { finish: "failed" }, "failed", "non_finite", 0, 0],
  ["nonconverged_outcome", { finish: "nonconverged" }, "nonconverged", null, 0, 5],
  ["cancelled_outcome", { finish: "cancelled" }, "cancelled", null, 0, 5],
  ["trap_is_failed_worker_trap", { finish: "trap" }, "failed", "worker_trap", 101, 0],
  ["exit_without_terminal_is_failed", { finish: "exit_without_terminal" }, "failed", "protocol_violation", 0, 0],
  ["oversized_line_is_failed", { finish: "oversized_line" }, "failed", "protocol_violation", 0, 0],
];
for (const [name, changes, outcome, errorCode, exitCode, count] of endings) {
  Deno.test(name, () =>
    withStore(async (storeDir) => {
      const done = await run(changes, storeDir);
      assert.deepEqual([done.outcome, done.errorCode, done.exitCode, done.stored.length], [outcome, errorCode, exitCode, count]);
    }));
}

Deno.test("hang_is_interrupted", () =>
  withStore(async (storeDir) => {
    const started = Date.now();
    const done = await run({ finish: "hang" }, storeDir, 2000);
    assert.equal(done.outcome, "interrupted");
    assert.equal(done.stored.length, 0);
    assert.ok(Date.now() - started < 15000);
  }));

Deno.test("tampered_output_is_integrity_and_nothing_stored", () =>
  withStore(async (storeDir) => {
    const root = await Deno.makeTempDir();
    try {
      const { lines } = await rawRun(root, runLine);
      const digest = JSON.parse(lines.at(-1)!).manifest_sha256 as Sha256Hex;
      const path = `${root}/out/forces.bsar`;
      const data = await Deno.readFile(path);
      data[data.length - 1]! ^= 1;
      await Deno.writeFile(path, data);
      const result = await verifyAndStore(`${root}/out`, digest, storeDir);
      assert.ok(!result.ok);
      assert.equal(result.error.code, "integrity");
      assert.deepEqual(Array.from(Deno.readDirSync(storeDir)), []);
      data[data.length - 1]! ^= 1;
      await Deno.writeFile(path, data);
      assert.ok((await verifyAndStore(`${root}/out`, digest, storeDir)).ok);
    } finally {
      await Deno.remove(root, { recursive: true });
    }
  }));

Deno.test("flipped_store_byte", () =>
  withStore(async (storeDir) => {
    const done = await run({}, storeDir);
    const forces = done.stored.find((s) => s.name === "forces")!;
    const data = await Deno.readFile(forces.path);
    data[data.length - 1]! ^= 1;
    await Deno.writeFile(forces.path, data);
    // A second process reads it back, so the log line is taken from its real stdout.
    const script = `import { readStored } from ${JSON.stringify(new URL("./run_probe.ts", import.meta.url).href)};` +
      `const r = await readStored(${JSON.stringify(storeDir)}, ${JSON.stringify(forces.sha256)}, "attempt-1");` +
      `console.log(r.ok ? "ok" : r.error.code);`;
    const scriptDir = await Deno.makeTempDir();
    try {
      await Deno.writeTextFile(`${scriptDir}/read.ts`, script);
      const child = await new Deno.Command(Deno.execPath(), {
        args: ["run", "--config", `${repo}deno.json`, "--allow-read", `${scriptDir}/read.ts`],
      }).output();
      assert.equal(child.code, 0, new TextDecoder().decode(child.stderr));
      const [log, code] = new TextDecoder().decode(child.stdout).trim().split("\n");
      assert.equal(code, "integrity");
      const line = JSON.parse(log!);
      assert.deepEqual(
        [line.level, line.event, line.attempt_id, line.expected, line.actual],
        ["error", "artifact_integrity_failed", "attempt-1", forces.sha256.slice(0, 12), (await sha256Hex(data)).slice(0, 12)],
      );
      assert.ok(!log!.includes(storeDir));
    } finally {
      await Deno.remove(scriptDir, { recursive: true });
    }
  }));

Deno.test("blood_digest_of_canonical_config_matches", async () => {
  const canonical = canonicalize(config());
  assert.ok(canonical.ok);
  const bytes = encoder.encode(canonical.value);
  const child = new Deno.Command(binary, { args: ["probe", "sha256"], stdin: "piped", stdout: "piped" }).spawn();
  const writer = child.stdin.getWriter();
  await writer.write(bytes);
  await writer.close();
  const done = await child.output();
  const got = JSON.parse(new TextDecoder().decode(done.stdout));
  assert.equal(got.len, bytes.length);
  assert.equal(got.sha256, await sha256Hex(bytes));
});

const line = (seq: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ protocol: "1.0", type: "event", job_id: "j", attempt_id: "a", seq, kind: "phase", phase: "compute", progress: null, ...extra });
const terminal = (seq: number) =>
  JSON.stringify({
    protocol: "1.0", type: "terminal", job_id: "j", attempt_id: "a", seq, outcome: "succeeded",
    error: null, manifest_ref: "manifest.json", manifest_sha256: "0".repeat(64),
  });
const padded = (bytes: number) => line(1, { phase: "x".repeat(bytes - line(1, { phase: "" }).length) });

Deno.test("classify_accepts_a_whole_run", () => {
  const got = classify([line(1), terminal(2)], 0, null, false);
  assert.deepEqual([got.outcome, got.errorCode, got.events.length, got.manifestSha256], ["succeeded", null, 1, "0".repeat(64)]);
});

const violations: [string, string[], number][] = [
  ["seq_gap", [line(1), terminal(3)], 0],
  ["line_after_terminal", [terminal(1), line(2)], 0],
  ["schema_invalid_line", [line(1, { extra: 1 }), terminal(2)], 0],
  ["not_json", ["{", terminal(2)], 0],
  ["line_of_262145_bytes", [padded(262145), terminal(2)], 0],
  ["no_terminal", [line(1)], 0],
  ["terminal_with_nonzero_exit", [terminal(1)], 2],
];
for (const [name, lines, exit] of violations) {
  Deno.test(`classify_${name}_is_protocol_violation`, () => {
    const got = classify(lines, exit, null, false);
    assert.deepEqual([got.outcome, got.errorCode, got.manifestSha256], ["failed", "protocol_violation", null]);
  });
}

Deno.test("classify_line_of_262144_bytes_is_accepted", () => {
  assert.equal(encoder.encode(padded(262144)).length, 262144);
  assert.equal(classify([padded(262144), terminal(2)], 0, null, false).outcome, "succeeded");
});

Deno.test("classify_signal_and_timeout_are_interrupted", () => {
  assert.equal(classify([terminal(1)], 137, "SIGKILL", false).outcome, "interrupted");
  assert.equal(classify([], 0, null, true).outcome, "interrupted");
});
