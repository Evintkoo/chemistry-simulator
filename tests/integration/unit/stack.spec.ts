import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { baseUrl, engineExec, setReferences, stack } from "../helpers/stack.ts";

beforeAll(() => stack("up").then(() => {}));
afterAll(() => stack("down", "--reset").then(() => {}));

test("baseUrl is the port of plan 06", () => {
  expect(baseUrl).toBe("http://localhost:8086");
});

test("stack returns stdout and rejects an unknown command", async () => {
  await expect(stack("sql", "select 6 * 7")).resolves.toBe("42\n");
  await expect(stack("nope")).rejects.toThrow("stack.py nope exited 2");
});

test("engineExec passes files and returns a non-zero code", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bstudio-"));
  writeFileSync(join(dir, "in"), "a");
  const done = await engineExec(["sh", "-c", "cat - in > out; echo done; exit 3"], {
    stdin: "b",
    put: { in: join(dir, "in") },
    get: { out: join(dir, "out") },
  });
  expect(done).toEqual({ code: 3, stdout: "done\n" });
  expect(readFileSync(join(dir, "out"), "utf-8")).toBe("ba");
});

test("setReferences accepts the empty table and refuses a file that is not there", async () => {
  await expect(setReferences(null)).resolves.toBeUndefined();
  await expect(setReferences("/no/such/file.json")).rejects.toThrow("references");
});
