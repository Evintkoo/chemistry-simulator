import assert from "node:assert/strict";
import { verifyArtifacts } from "./verify.ts";
import { manifestOf, type OutputFile, probeFiles, sha, terminalLine, writeOutput } from "./testdata/output.ts";

const CONFIG = "c".repeat(64);
type Manifest = ReturnType<typeof manifestOf>;

/** Writes good output, applies one edit and verifies. */
async function verdict(o: {
  edit?: (m: Manifest, files: OutputFile[]) => void;
  after?: (outDir: string) => Promise<void>;
  digest?: string;
  action?: string;
} = {}): Promise<string> {
  const outDir = await Deno.makeTempDir();
  try {
    const files = probeFiles();
    const manifest = manifestOf(CONFIG, files, "succeeded", "accepted");
    o.edit?.(manifest, files);
    const digest = await writeOutput(outDir, files, manifest);
    await o.after?.(outDir);
    const result = await verifyArtifacts(outDir, terminalLine("succeeded", o.digest ?? digest), {
      configSha256: CONFIG,
      action: o.action ?? "probe",
    });
    if (result.ok) return "ok";
    assert.equal(result.error.code, "integrity");
    return result.error.message;
  } finally {
    await Deno.remove(outDir, { recursive: true });
  }
}

Deno.test("untouched output verifies", async () => {
  assert.equal(await verdict(), "ok");
});

Deno.test("each single edit is refused", async () => {
  const at = (m: Manifest, path: string) => m.artifacts.find((a) => a.path === path)!;
  const flip = async (path: string) => {
    const bytes = await Deno.readFile(path);
    bytes[bytes.length - 1] ^= 1;
    await Deno.writeFile(path, bytes);
  };
  const cases: [string, Parameters<typeof verdict>[0], RegExp][] = [
    ["manifest digest", { digest: sha("other") }, /manifest digest differs/],
    ["schema", { edit: (m) => void (m.schema = "manifest/2") }, /schema/],
    ["config digest", { edit: (m) => void (m.config_sha256 = "d".repeat(64)) }, /another config/],
    ["dtype", { edit: (m) => void (at(m, "forces.bsar").dtype = "f32") }, /header differs/],
    ["shape", { edit: (m) => void (at(m, "forces.bsar").shape = [3, 2]) }, /header differs/],
    ["payload length", {
      edit: (m, files) => {
        const forces = files.find((f) => f.path === "forces.bsar")!;
        forces.bytes = new Uint8Array([...forces.bytes, 0, 0, 0, 0, 0, 0, 0, 0]);
        Object.assign(at(m, "forces.bsar"), { bytes: forces.bytes.length, sha256: sha(forces.bytes) });
      },
    }, /header differs/],
    ["size", { edit: (m) => void (at(m, "checkpoint.bin").bytes += 1) }, /size differs/],
    ["artifact digest", { after: (dir) => flip(`${dir}/checkpoint.bin`) }, /digest differs/],
    ["../ name", { edit: (m) => void (at(m, "checkpoint.bin").path = "../checkpoint.bin") }, /schema|unsafe/],
    ["repeated name", { edit: (m) => void m.artifacts.push({ ...at(m, "checkpoint.bin") }) }, /repeated/],
    ["missing file", { after: (dir) => Deno.remove(`${dir}/checkpoint.bin`) }, /missing/],
    ["symlink", {
      after: async (dir) => {
        await Deno.rename(`${dir}/checkpoint.bin`, `${dir}/real`);
        await Deno.symlink(`${dir}/real`, `${dir}/checkpoint.bin`);
      },
    }, /not a regular file/],
    ["manifest symlink", {
      after: async (dir) => {
        await Deno.rename(`${dir}/manifest.json`, `${dir}/real`);
        await Deno.symlink(`${dir}/real`, `${dir}/manifest.json`);
      },
    }, /not a regular file/],
    ["fifo", {
      after: async (dir) => {
        await Deno.remove(`${dir}/checkpoint.bin`);
        assert.ok((await new Deno.Command("mkfifo", { args: [`${dir}/checkpoint.bin`] }).output()).success);
      },
    }, /not a regular file/],
    ["a required file of md is missing", { action: "md" }, /required file/],
  ];
  for (const [name, edit, expected] of cases) assert.match(await verdict(edit), expected, name);
});
