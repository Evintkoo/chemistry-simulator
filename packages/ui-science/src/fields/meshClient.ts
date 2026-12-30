import type { isosurface, signedLobes } from "./marchingTetrahedra.ts";
import type { MeshRequest } from "./meshHandler.ts";

type MeshResult = ReturnType<typeof isosurface> | ReturnType<typeof signedLobes>;

export function createMeshClient(worker: Worker) {
  const pending = new Map<number, { resolve(r: MeshResult): void; reject(reason: unknown): void }>();
  let nextId = 0;
  let disposed = false;

  const rejectAll = (reason: Error) => {
    for (const call of [...pending.values()]) call.reject(reason);
    pending.clear();
  };
  worker.addEventListener("message", (e: MessageEvent<{ id: number; result: MeshResult }>) => {
    // A result nobody waits for any more is stale and dropped.
    pending.get(e.data.id)?.resolve(e.data.result);
    pending.delete(e.data.id);
  });
  worker.addEventListener("error", () => rejectAll(new Error("mesh worker failed")));

  return {
    mesh(req: MeshRequest, signal: AbortSignal): Promise<MeshResult> {
      return new Promise((resolve, reject) => {
        if (disposed) return reject(new Error("mesh client disposed"));
        if (signal.aborted) return reject(signal.reason);
        nextId += 1;
        const id = nextId;
        const abort = () => {
          pending.delete(id);
          reject(signal.reason);
        };
        signal.addEventListener("abort", abort, { once: true });
        const done = () => signal.removeEventListener("abort", abort);
        pending.set(id, {
          resolve: (r) => (done(), resolve(r)),
          reject: (reason) => (done(), reject(reason)),
        });
        // Copied, not transferred: the caller keeps its field.
        worker.postMessage({ id, req });
      });
    },
    dispose(): void {
      disposed = true;
      rejectAll(new Error("mesh client disposed"));
      worker.terminate();
    },
  };
}
