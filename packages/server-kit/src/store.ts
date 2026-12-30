/// <reference lib="deno.ns" />
import { createHash } from "node:crypto";
import type { DomainError, Result } from "@bstudio/domain-core/base";
import type { Tx } from "./db.ts";

export const BLOCK_BYTES = 4 * 1024 * 1024;

export type Placed = { readonly sha256: string; readonly bytes: number; readonly blocks: string[] };

const integrity = (message: string): Result<never, DomainError> => ({
  ok: false,
  error: { code: "integrity", message },
});

export const objectPath = (dataDir: string, sha256: string): string =>
  `${dataDir}/objects/${sha256.slice(0, 2)}/${sha256}`;

export async function lockStoreShared(tx: Tx): Promise<void> {
  await tx`select pg_advisory_xact_lock_shared(42001, 3)`;
}

/** mkdir, then chmod 2770 only when this call created the directory (the other container may own it). */
export async function makeStoreDir(path: string): Promise<void> {
  try {
    await Deno.mkdir(path);
  } catch (e) {
    if (e instanceof Deno.errors.AlreadyExists) return;
    throw e;
  }
  await Deno.chmod(path, 0o2770);
}

async function syncDir(path: string): Promise<void> {
  const dir = await Deno.open(path);
  try {
    await dir.sync();
  } finally {
    dir.close();
  }
}

async function writeAll(file: Deno.FsFile, bytes: Uint8Array): Promise<void> {
  let done = 0;
  while (done < bytes.length) done += await file.write(bytes.subarray(done));
}

/** Writes the source into the content store. The caller holds the shared store lock. */
export async function placeFile(
  tx: Tx,
  dataDir: string,
  source: ReadableStream<Uint8Array>,
  expect?: { readonly sha256: string; readonly bytes: number },
): Promise<Result<Placed, DomainError>> {
  await makeStoreDir(`${dataDir}/tmp`);
  const temp = `${dataDir}/tmp/${crypto.randomUUID()}`;
  const whole = createHash("sha256");
  const blocks: string[] = [];
  let block = createHash("sha256");
  let inBlock = 0;
  let bytes = 0;
  let renamed = false;
  try {
    const file = await Deno.open(temp, { write: true, createNew: true, mode: 0o640 });
    try {
      await Deno.chmod(temp, 0o640);
      for await (const chunk of source) {
        whole.update(chunk);
        for (let at = 0; at < chunk.length;) {
          const part = chunk.subarray(at, at + BLOCK_BYTES - inBlock);
          block.update(part);
          inBlock += part.length;
          at += part.length;
          if (inBlock === BLOCK_BYTES) {
            blocks.push(block.digest("hex"));
            block = createHash("sha256");
            inBlock = 0;
          }
        }
        await writeAll(file, chunk);
        bytes += chunk.length;
      }
      if (inBlock > 0) blocks.push(block.digest("hex"));
      await file.sync();
    } finally {
      file.close();
    }
    const sha256 = whole.digest("hex");
    if (expect !== undefined && (expect.sha256 !== sha256 || expect.bytes !== bytes)) {
      return integrity("content differs from the verified digest or size");
    }
    await makeStoreDir(`${dataDir}/objects`);
    const dir = `${dataDir}/objects/${sha256.slice(0, 2)}`;
    await makeStoreDir(dir);
    // Also over an existing file: that repairs a damaged copy.
    await Deno.rename(temp, objectPath(dataDir, sha256));
    renamed = true;
    await syncDir(dir);
    await tx`update app.artifacts set corrupt_at = null where sha256 = ${sha256} and corrupt_at is not null`;
    return { ok: true, value: { sha256, bytes, blocks } };
  } finally {
    if (!renamed) await Deno.remove(temp).catch(() => {});
  }
}

/** Reads block `index` (at most BLOCK_BYTES) and checks its digest; null when short or different. */
async function readBlock(file: Deno.FsFile, index: number, digest: string): Promise<Uint8Array | null> {
  const buffer = new Uint8Array(BLOCK_BYTES);
  await file.seek(index * BLOCK_BYTES, Deno.SeekMode.Start);
  let size = 0;
  while (size < BLOCK_BYTES) {
    const n = await file.read(buffer.subarray(size));
    if (n === null) break;
    size += n;
  }
  const data = buffer.subarray(0, size);
  return createHash("sha256").update(data).digest("hex") === digest ? data : null;
}

/** A stream of `length` bytes from `start`; every covering block is checked before any byte is returned. */
export async function openVerified(
  dataDir: string,
  sha256: string,
  blocks: readonly string[],
  start: number,
  length: number,
): Promise<Result<ReadableStream<Uint8Array>, DomainError>> {
  let file: Deno.FsFile;
  try {
    file = await Deno.open(objectPath(dataDir, sha256));
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return integrity("stored file is missing");
    throw e;
  }
  const end = start + length;
  const first = Math.floor(start / BLOCK_BYTES);
  const last = length === 0 ? first - 1 : Math.floor((end - 1) / BLOCK_BYTES);
  let cached: Uint8Array | null = null;
  for (let i = first; i <= last; i++) {
    cached = i < blocks.length ? await readBlock(file, i, blocks[i]) : null;
    if (cached === null || cached.length < Math.min(end - i * BLOCK_BYTES, BLOCK_BYTES)) {
      file.close();
      return integrity("stored file does not match its digests");
    }
  }
  if (first !== last) cached = null;
  let next = first;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (next > last) {
        file.close();
        controller.close();
        return;
      }
      const data: Uint8Array | null = cached ?? await readBlock(file, next, blocks[next]);
      if (data === null) {
        file.close();
        controller.error(new Error("stored file changed while being read"));
        return;
      }
      const from = next * BLOCK_BYTES;
      controller.enqueue(data.subarray(Math.max(start - from, 0), Math.min(end - from, data.length)));
      cached = null;
      next++;
    },
    cancel() {
      file.close();
    },
  }, { highWaterMark: 0 });
  return { ok: true, value: stream };
}
