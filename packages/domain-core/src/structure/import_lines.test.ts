// The line reader decodes one line at a time and keeps padded rows as tokens.
import { describe, expect, it } from "vitest";
import { parseStructure } from "./import.ts";

const options = { format: "xyz", units: "lj_reduced", cell: [10, 10, 10] } as const;
const parse = (text: string) => parseStructure(new TextEncoder().encode(text), { ...options, cell: [10, 10, 10] });

describe("padded rows", () => {
  it("give the structure of the unpadded file, with and without a final newline", () => {
    const plain = parse("2\nc\nA 1 1 1\nA 3 1 1\n");
    const pad = " ".repeat(1000);
    const padded = parse(`\uFEFF2\r\nc\r\n${pad}A${pad}1 1 1${pad}\r\nA 3 1 1${pad}\r\n\r\n   \r\n`);
    expect(plain.ok).toBe(true);
    expect(padded).toEqual(plain);
  });

  it("still reports invalid UTF-8 and a long line further down", () => {
    const issue = (bytes: Uint8Array) => {
      const got = parseStructure(bytes, { ...options, cell: [10, 10, 10] });
      return got.ok ? "ok" : got.error.issues![0].code;
    };
    const head = new TextEncoder().encode("2\nc\nA 1 1 1\n");
    expect(issue(new Uint8Array([...head, 0xff, 0x0a]))).toBe("invalid_utf8");
    expect(issue(new Uint8Array([...head, 0xff, 0x0a, ...new Uint8Array(4097).fill(65)]))).toBe("line_too_long");
  });
});
