import { expect, it } from "vitest";
import { spawnArtifactWorker, spawnMeshWorker } from "./index.ts";

it("starts each worker of the package", () => {
  for (const spawn of [spawnArtifactWorker, spawnMeshWorker]) {
    const worker = spawn();
    expect(worker).toBeInstanceOf(Worker);
    worker.terminate();
  }
});
