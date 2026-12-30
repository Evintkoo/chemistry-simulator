import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { canonicalize, type Json } from "./canonical.ts";

const text = (value: Json): string => {
  const result = canonicalize(value);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};
const refusal = (value: unknown): string | null => {
  const result = canonicalize(value as Json);
  return result.ok ? null : result.error.code;
};
const vector = (path: string): string => readFileSync(new URL(`./testdata/${path}`, import.meta.url), "utf8");

test("canonicalize sorts keys", () => {
  expect(text({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  expect(text([-0, 1e21, 0.000001, 1e-7])).toBe("[0,1e+21,0.000001,1e-7]");
});

test("rejects NaN and Infinity", () => {
  expect(refusal(Number.NaN)).toBe("validation");
  expect(refusal([Number.POSITIVE_INFINITY])).toBe("validation");
  expect(refusal({ a: Number.NEGATIVE_INFINITY })).toBe("validation");
});

test("rejects lone surrogate", () => {
  expect(refusal("\ud800")).toBe("validation");
  expect(refusal({ "\udc00": 1 })).toBe("validation");
  expect(text("\ud83d\ude00")).toBe('"\ud83d\ude00"');
});

test("rejects_non_json_values", () => {
  const cycle: unknown[] = [];
  cycle.push(cycle);
  for (const value of [undefined, 1n, new Date(0), () => 1, Symbol("s"), { a: undefined }, new Array(1), cycle]) {
    expect(refusal(value)).toBe("validation");
  }
  const shared = { a: 1 };
  expect(text([shared, shared])).toBe('[{"a":1},{"a":1}]');
});

test("matches RFC 8785 test vectors", () => {
  const names = ["arrays", "french", "structures", "unicode", "values", "weird"];
  expect(names).toHaveLength(6);
  for (const name of names) {
    expect(text(JSON.parse(vector(`input/${name}.json`)) as Json), name).toBe(vector(`output/${name}.json`));
  }
});

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}

test("T-M-S24 T-Q-S24 canonicalize does not mutate its input", () => {
  const input = deepFreeze({ b: [3, 1, 2], a: { d: 1, c: 2 } });
  expect(text(input)).toBe('{"a":{"c":2,"d":1},"b":[3,1,2]}');
  expect(Object.keys(input)).toEqual(["b", "a"]);
  expect(input.b).toEqual([3, 1, 2]);
});

test("canonical matches python rfc8785", async () => {
  const seed = 8785;
  console.log(`fast-check seed ${seed}`);
  const values = (await fc.sample(fc.jsonValue({ stringUnit: "grapheme" }), { numRuns: 500, seed })) as Json[];
  expect(values).toHaveLength(500);
  // parse_int=float: rfc8785 refuses Python ints beyond 2^53, while JSON numbers are doubles.
  const script = [
    "import json, sys, rfc8785",
    "cases = json.loads(sys.stdin.buffer.read(), parse_int=float)",
    "out = [rfc8785.dumps(case).decode('utf-8') for case in cases]",
    "sys.stdout.buffer.write(json.dumps(out).encode('utf-8'))",
  ].join("\n");
  const run = spawnSync("uv", ["run", "--frozen", "python", "-c", script], {
    input: JSON.stringify(values),
    encoding: "utf8",
    maxBuffer: 1 << 26,
  });
  expect(run.status, run.stderr).toBe(0);
  expect(values.map(text)).toEqual(JSON.parse(run.stdout));
});

test("lets an error of the value itself through", () => {
  const broken = { get a(): number { throw new TypeError("boom"); } };
  expect(() => canonicalize(broken)).toThrow("boom");
});
