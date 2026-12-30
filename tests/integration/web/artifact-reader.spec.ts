// W06-02: the browser's artifact worker against a stored file decoded by Python.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import type { ArtifactInfo } from "@bstudio/contracts";
import { newProject, stored, submit, settle, api, unwrap } from "../helpers/api.ts";
import { fcc, mdParameters } from "../helpers/examples.ts";
import { ROOT, stack } from "../helpers/stack.ts";

const ENTRY = `
import { createArtifactClient } from "./packages/ui-science/src/fields/artifactClient.ts";
const client = createArtifactClient(new Worker("/__reader/worker.js"), () => {});
window.readRows = async (artifact, offset, count, abort) => {
  const controller = new AbortController();
  const reading = client.rows(artifact, offset, count, controller.signal);
  if (abort) controller.abort();
  try {
    const result = await reading;
    return result.ok ? { values: Array.from(result.value) } : { error: result.error };
  } catch (e) {
    return { rejected: e.name };
  }
};`;

const DECODE = `
import json, struct, sys
data = open(sys.argv[1], "rb").read()
start = 12 + struct.unpack_from("<I", data, 8)[0]
header = json.loads(data[12:start])
print(json.dumps({"shape": header["shape"], "values": list(struct.unpack_from("<%dd" % (header["payload_bytes"] // 8), data, start))}))
`;

type Reply = { values?: number[]; error?: string; rejected?: string };
type ReadRows = (artifact: ArtifactInfo, offset: number, count: number, abort: boolean) => Promise<Reply>;

async function bundle(options: Parameters<typeof build>[0]): Promise<string> {
  const made = await build({ bundle: true, write: false, format: "iife", tsconfig: join(ROOT, "tsconfig.json"), ...options });
  return made.outputFiles![0].text;
}

test("W06-02 reader equals python decode of a stored artifact", async ({ page }) => {
  const project = await newProject("materials", "W06-02");
  const structure = await unwrap(api().createStructure(project.id, { source: "inline", structure: fcc(4), parentId: null }));
  const job = await submit(project.id, { structureId: structure.id, action: "md", seed: 2, parameters: mdParameters(1000), inputs: [] });
  expect((await settle(job.attempt.id, 300_000)).state).toBe("succeeded");
  const dir = mkdtempSync(join(tmpdir(), "bstudio-"));
  const positions = (await stored(job.attempt.id, dir)).find((a) => a.name === "positions.bsar")!;
  const python = JSON.parse(execFileSync("python3", ["-I", "-c", DECODE, join(dir, "positions.bsar")], { encoding: "utf-8" })) as { shape: number[]; values: number[] };

  const entry = await bundle({ stdin: { contents: ENTRY, resolveDir: ROOT, loader: "js" } });
  const worker = await bundle({ entryPoints: [join(ROOT, "packages/ui-science/src/fields/artifact.worker.ts")] });
  // Only /__reader is served here; everything under /api reaches the real server.
  await page.context().route("**/__reader/**", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").at(-1);
    if (name === "entry.js") return route.fulfill({ contentType: "text/javascript", body: entry });
    if (name === "worker.js") return route.fulfill({ contentType: "text/javascript", body: worker });
    return route.fulfill({ contentType: "text/html", body: '<!doctype html><script src="/__reader/entry.js"></script>' });
  });
  await page.goto("/__reader/index.html");
  const rows = (offset: number, count: number, abort = false) =>
    page.evaluate(([a, o, c, x]) => (window as unknown as { readRows: ReadRows }).readRows(a, o, c, x), [positions, offset, count, abort] as const);

  const frames = positions.shape![0];
  expect(frames).toBeGreaterThan(0);
  expect(frames).toBe(python.shape[0]);
  const width = python.values.length / frames;
  for (let frame = 0; frame < frames; frame++) {
    expect((await rows(frame, 1)).values).toEqual(python.values.slice(frame * width, (frame + 1) * width));
  }
  const reply = await page.request.get(api().artifactDataUrl(positions.id, 1, 1));
  expect(reply.headers()["x-bsim-dtype"]).toBe("f64");
  expect(reply.headers()["x-bsim-offset"]).toBe("1");
  expect(await rows(0, 1, true)).toEqual({ rejected: "AbortError" });

  await stack("corrupt", positions.sha256);
  expect(await rows(0, frames)).toEqual({ error: "integrity" });
});
