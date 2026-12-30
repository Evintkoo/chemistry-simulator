import type { ArtifactInfo } from "@bstudio/contracts";
import type { Result } from "@bstudio/domain-core";
import type { ReadErrorCode, TypedArray } from "./rows.ts";

type ReadResult = Result<TypedArray, ReadErrorCode>;

/** `baseUrl` is empty in the app: the worker reads from its own origin. */
export function createArtifactClient(worker: Worker, onReject: (code: ReadErrorCode) => void, baseUrl = "") {
  const pending = new Map<number, { resolve(r: ReadResult): void; reject(reason: unknown): void }>();
  let nextId = 0;
  let disposed = false;

  const rejectAll = (reason: Error) => {
    for (const call of [...pending.values()]) call.reject(reason);
    pending.clear();
  };
  worker.addEventListener("message", (e: MessageEvent<{ id: number; result: ReadResult }>) => {
    const call = pending.get(e.data.id);
    if (call === undefined) return;
    pending.delete(e.data.id);
    if (!e.data.result.ok) onReject(e.data.result.error);
    call.resolve(e.data.result);
  });
  worker.addEventListener("error", () => rejectAll(new Error("artifact worker failed")));

  return {
    rows(a: ArtifactInfo, offset: number, count: number, signal: AbortSignal): Promise<ReadResult> {
      return new Promise((resolve, reject) => {
        if (disposed) return reject(new Error("artifact client disposed"));
        if (signal.aborted) return reject(signal.reason);
        nextId += 1;
        const id = nextId;
        const abort = () => {
          pending.delete(id);
          worker.postMessage({ type: "abort", id });
          reject(signal.reason);
        };
        signal.addEventListener("abort", abort, { once: true });
        const done = () => signal.removeEventListener("abort", abort);
        pending.set(id, {
          resolve: (r) => (done(), resolve(r)),
          reject: (reason) => (done(), reject(reason)),
        });
        worker.postMessage({ type: "read", id, baseUrl, artifact: a, offset, count });
      });
    },
    dispose(): void {
      disposed = true;
      rejectAll(new Error("artifact client disposed"));
      worker.terminate();
    },
  };
}
