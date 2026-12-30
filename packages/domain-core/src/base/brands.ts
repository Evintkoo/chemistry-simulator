import type { Brand } from "./result.ts";

export type ProjectId = Brand<string, "ProjectId">;
export type StructureId = Brand<string, "StructureId">;
export type RecipeId = Brand<string, "RecipeId">;
export type JobId = Brand<string, "JobId">;
export type AttemptId = Brand<string, "AttemptId">;
export type ArtifactId = Brand<string, "ArtifactId">;
export type Sha256Hex = Brand<string, "Sha256Hex">;
