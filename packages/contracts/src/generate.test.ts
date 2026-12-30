import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { generate } from "./generate.ts";

test("generated output is up to date", async () => {
  const committed = fileURLToPath(new URL("../generated", import.meta.url));
  const fresh = await mkdtemp(join(tmpdir(), "contracts-"));
  try {
    await generate(fresh);
    const names = ["openapi.ts", "types.ts", "validators.d.ts", "validators.js"];
    expect((await readdir(committed)).sort()).toEqual(names);
    expect((await readdir(fresh)).sort()).toEqual(names);
    for (const name of names) {
      expect((await readFile(join(fresh, name))).equals(await readFile(join(committed, name))), name).toBe(true);
    }
  } finally {
    await rm(fresh, { recursive: true, force: true });
  }
}, 60_000);
