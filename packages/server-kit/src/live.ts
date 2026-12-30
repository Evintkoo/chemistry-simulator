// The files of the live preview under `<data>/live`: temporary, never in the database, a hash or a backup.
import { LIVE_MAGIC, LIVE_MAX_FRAME_BYTES, type LiveControl } from "@bstudio/contracts";
import { makeStoreDir } from "./store.ts";

export const liveDir = (dataDir: string): string => `${dataDir}/live`;
export const liveFramePath = (dataDir: string, attemptId: string): string => `${liveDir(dataDir)}/${attemptId}.bin`;
export const liveControlPath = (dataDir: string, attemptId: string): string =>
  `${liveDir(dataDir)}/${attemptId}.control.json`;
/** Written by the scheduler for a live run: the control in force, after its rules (the form of the control file). */
export const liveStatePath = (dataDir: string, attemptId: string): string =>
  `${liveDir(dataDir)}/${attemptId}.state.json`;
/** Touched by the API while a stream is open; the scheduler reads its time. */
export const liveWatchedPath = (dataDir: string, attemptId: string): string =>
  `${liveDir(dataDir)}/${attemptId}.watched`;

/** The control file the worker reads (L1); the scheduler's copy under `<data>/live` has the same form. */
export const controlText = (c: LiveControl): string =>
  JSON.stringify({ v: 1, paused: c.paused, steps_per_second: c.stepsPerSecond });

export function parseControl(text: string): LiveControl | null {
  try {
    const file = JSON.parse(text);
    if (file?.v !== 1 || typeof file.paused !== "boolean" || typeof file.steps_per_second !== "number") return null;
    return { paused: file.paused, stepsPerSecond: file.steps_per_second };
  } catch {
    return null;
  }
}

/** Replaces `path` at once, with exactly `mode`: the umask would otherwise hide it from the other process. */
export async function replaceFile(path: string, content: string | Uint8Array, mode: number): Promise<void> {
  const temp = `${path}.${crypto.randomUUID()}.tmp`;
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  try {
    await Deno.writeFile(temp, bytes, { createNew: true, mode });
    await Deno.chmod(temp, mode);
    await Deno.rename(temp, path);
  } catch (e) {
    await Deno.remove(temp).catch(() => {});
    throw e;
  }
}

export async function writeLiveControl(dataDir: string, attemptId: string, control: LiveControl): Promise<void> {
  await makeStoreDir(liveDir(dataDir));
  await replaceFile(liveControlPath(dataDir, attemptId), controlText(control), 0o640);
}

export async function removeLive(dataDir: string, attemptId: string): Promise<void> {
  for (const path of [liveFramePath, liveControlPath, liveStatePath, liveWatchedPath]) {
    await Deno.remove(path(dataDir, attemptId)).catch((e) => {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
    });
  }
}

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

export const liveFrameSeq = (bytes: Uint8Array): number | null => liveFrameInfo(bytes)?.seq ?? null;

/**
 * The `seq` and `step` of a whole, well formed BSLV frame; null for anything else. The bytes come from a worker: magic,
 * version, sizes and that the arrays fill the file exactly are all checked.
 */
export function liveFrameInfo(bytes: Uint8Array): { seq: number; step: number } | null {
  if (bytes.length < 12 || bytes.length > LIVE_MAX_FRAME_BYTES) return null;
  if (new TextDecoder().decode(bytes.subarray(0, 4)) !== LIVE_MAGIC) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(8, true);
  const start = 12 + length;
  if (view.getUint32(4, true) !== 1 || start % 8 !== 0 || start > bytes.length) return null;
  let header;
  try {
    header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(12, start)));
  } catch {
    return null;
  }
  if (!isCount(header?.seq) || !isCount(header.step) || (header.kind !== "atoms" && header.kind !== "density")) {
    return null;
  }
  if (!Array.isArray(header.arrays)) return null;
  let size = start;
  for (const array of header.arrays) {
    const shape = array?.shape;
    if (typeof array?.name !== "string" || !Array.isArray(shape) || !shape.every(isCount)) return null;
    size += 4 * shape.reduce((n: number, d: number) => n * d, 1);
  }
  return size === bytes.length ? { seq: header.seq, step: header.step } : null;
}
