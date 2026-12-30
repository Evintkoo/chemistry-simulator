// An artifact over the API's size per request cannot be a link: it is read in windows and joined here.
import { MAX_ARTIFACT_CHUNK_BYTES, type ArrayDtype, type ArtifactInfo } from "@bstudio/contracts";
import { err, ok, type Result } from "@bstudio/domain-core";
import type { ApiError } from "@bstudio/web-client";

export type Window = { readonly offset: number; readonly count: number };

const SIZES: Record<ArrayDtype, number> = { f64: 8, f32: 4, u32: 4, i32: 4 };

/** Rows of an array, or bytes of any other file, in as few requests as the API's limit allows. */
export function artifactWindows(a: ArtifactInfo): Window[] {
  const array = a.dtype !== null && a.shape !== null;
  const rows = array ? a.shape![0]! : a.bytes;
  const row = array ? a.shape!.slice(1).reduce((size, n) => size * n, SIZES[a.dtype!]) : 1;
  const each = Math.max(1, Math.floor(MAX_ARTIFACT_CHUNK_BYTES / Math.max(1, row)));
  return Array.from({ length: Math.max(1, Math.ceil(rows / each)) }, (_, i) =>
    ({ offset: i * each, count: Math.min(each, rows - i * each) }));
}

export async function fetchArtifact(windows: readonly Window[], url: (w: Window) => string): Promise<Result<Blob, ApiError>> {
  const parts: ArrayBuffer[] = [];
  for (const w of windows) {
    const reply = await fetch(url(w)).then(async (r) => (r.ok ? await r.arrayBuffer() : null)).catch(() => null);
    if (reply === null) {
      return err({ code: "unavailable", status: null, traceId: null, message: "the artifact could not be read", recoverable: true, issues: [] });
    }
    parts.push(reply);
  }
  return ok(new Blob(parts, { type: "application/octet-stream" }));
}
