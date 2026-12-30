// The host recomputes every digest of a worker's output before any of it may be stored (D7).
import { createHash } from "node:crypto";
import { type ResultManifest, validateContract } from "@bstudio/contracts";
import { type DomainError, type Result, sha256Hex } from "@bstudio/domain-core/base";
import { requiredArtifacts } from "@bstudio/domain-core/recipe";
import { readBsarHeader } from "@bstudio/server-kit";
import type { TerminalLine } from "./run-worker.ts";

const MAX_MANIFEST_BYTES = 8 * 1024 * 1024;
const MAX_HEADER_BYTES = 1024 * 1024;

/** `integrity`, with what `artifact_integrity_failed` logs. */
export type VerifyError = DomainError & { readonly kind: string; readonly expected: string; readonly actual: string };
export type Expect = { readonly configSha256: string; readonly action: string; readonly definitionKind?: string };

class Mismatch extends Error {
  constructor(message: string, readonly kind: string, readonly expected = "", readonly actual = "") {
    super(message);
  }
}

/** Size of a regular file; links, pipes and directories are refused without being opened. */
async function regularSize(path: string, kind: string): Promise<number> {
  let info: Deno.FileInfo;
  try {
    info = await Deno.lstat(path);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) throw new Mismatch("a listed file is missing", kind);
    throw e;
  }
  if (!info.isFile) throw new Mismatch("not a regular file", kind);
  return info.size;
}

async function fileDigest(path: string): Promise<string> {
  const hash = createHash("sha256");
  const file = await Deno.open(path);
  for await (const chunk of file.readable) hash.update(chunk); // closes the file
  return hash.digest("hex");
}

async function readAt(path: string, length: number): Promise<Uint8Array> {
  const file = await Deno.open(path);
  try {
    const buffer = new Uint8Array(length);
    let size = 0;
    while (size < length) {
      const n = await file.read(buffer.subarray(size));
      if (n === null) break;
      size += n;
    }
    return buffer.subarray(0, size);
  } finally {
    file.close();
  }
}

async function checkArray(path: string, a: ResultManifest["artifacts"][number]): Promise<void> {
  const prefix = await readAt(path, 12);
  const length = prefix.length === 12 ? new DataView(prefix.buffer, prefix.byteOffset).getUint32(8, true) : 0;
  const header = readBsarHeader(await readAt(path, 12 + Math.min(length, MAX_HEADER_BYTES)));
  if (!header.ok) throw new Mismatch(header.error.message, a.kind);
  const { dtype, shape, units, payloadOffset, payloadBytes } = header.value;
  if (
    dtype !== a.dtype || units !== a.units || shape.length !== a.shape.length ||
    shape.some((n, i) => n !== a.shape[i]) || payloadOffset + payloadBytes !== a.bytes
  ) {
    throw new Mismatch("array header differs from the manifest", a.kind);
  }
}

async function readManifest(outDir: string, digest: string | null): Promise<ResultManifest> {
  if (digest === null) throw new Mismatch("the terminal line names no manifest", "manifest");
  const path = `${outDir}/manifest.json`;
  if (await regularSize(path, "manifest") > MAX_MANIFEST_BYTES) throw new Mismatch("manifest too large", "manifest");
  const bytes = await Deno.readFile(path);
  const actual = await sha256Hex(bytes);
  if (actual !== digest) throw new Mismatch("manifest digest differs", "manifest", digest, actual);
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Mismatch("manifest is not JSON", "manifest");
  }
  if (!validateContract("manifest", data).ok) throw new Mismatch("manifest breaks its schema", "manifest");
  return data as ResultManifest;
}

/** Call only when no worker process is left: nothing may change under our feet. */
export async function verifyArtifacts(
  outDir: string,
  terminal: TerminalLine,
  expect: Expect,
): Promise<Result<ResultManifest, VerifyError>> {
  try {
    const manifest = await readManifest(outDir, terminal.manifest_sha256);
    if (manifest.config_sha256 !== expect.configSha256) {
      throw new Mismatch("manifest is for another config", "manifest", expect.configSha256, manifest.config_sha256);
    }
    const seen = new Set(["manifest.json"]);
    for (const a of manifest.artifacts) {
      if (!/^[A-Za-z0-9_.-]+$/.test(a.path) || a.path === "." || a.path === ".." || seen.has(a.path)) {
        throw new Mismatch("unsafe or repeated file name", a.kind);
      }
      seen.add(a.path);
      const path = `${outDir}/${a.path}`;
      const size = await regularSize(path, a.kind);
      if (size !== a.bytes) throw new Mismatch("size differs", a.kind);
      const actual = await fileDigest(path);
      if (actual !== a.sha256) throw new Mismatch("digest differs", a.kind, a.sha256, actual);
      if (a.dtype !== "" || a.path.endsWith(".bsar")) await checkArray(path, a);
    }
    if (terminal.outcome === "succeeded") {
      const missing = requiredArtifacts(expect.action, expect.definitionKind).find((name) => !seen.has(name));
      if (missing !== undefined) throw new Mismatch(`required file ${missing} is missing`, missing);
    }
    return { ok: true, value: manifest };
  } catch (e) {
    if (!(e instanceof Mismatch)) throw e;
    const { message, kind, expected, actual } = e;
    return { ok: false, error: { code: "integrity", message, kind, expected, actual } };
  }
}
