export * from "./rows.ts";
export * from "./artifactClient.ts";
export * from "./marchingTetrahedra.ts";
export * from "./meshClient.ts";
export type { MeshRequest } from "./meshHandler.ts";

/** The app builds its clients on these: a worker URL only resolves from inside this package. */
export const spawnArtifactWorker = () => new Worker(new URL("./artifact.worker.ts", import.meta.url), { type: "module" });
export const spawnMeshWorker = () => new Worker(new URL("./mesh.worker.ts", import.meta.url), { type: "module" });
