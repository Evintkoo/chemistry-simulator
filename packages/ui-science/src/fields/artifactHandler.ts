import type { ArtifactInfo } from "@bstudio/contracts";
import { httpRowSource, readRows } from "./rows.ts";

export type ArtifactMessage =
  | { type: "read"; id: number; baseUrl: string; artifact: ArtifactInfo; offset: number; count: number }
  | { type: "abort"; id: number };

export function createArtifactHandler(
  post: (m: unknown, transfer: Transferable[]) => void,
  fetchImpl: typeof fetch,
): (e: MessageEvent) => void {
  const running = new Map<number, AbortController>();

  return (e) => {
    const message = e.data as ArtifactMessage;
    if (message.type === "abort") {
      running.get(message.id)?.abort();
      running.delete(message.id);
      return;
    }
    const { id, baseUrl, artifact, offset, count } = message;
    const controller = new AbortController();
    running.set(id, controller);
    readRows(httpRowSource(baseUrl, artifact, fetchImpl), artifact, offset, count, controller.signal).then(
      (result) => {
        running.delete(id);
        if (controller.signal.aborted) return;
        // Transferred, not copied.
        post({ id, result }, result.ok ? [result.value.buffer] : []);
      },
      () => {
        running.delete(id);
        if (!controller.signal.aborted) post({ id, result: { ok: false, error: "http" } }, []);
      },
    );
  };
}
