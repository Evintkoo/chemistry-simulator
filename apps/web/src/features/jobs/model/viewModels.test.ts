import { expect, it } from "vitest";
import type { JobListResponse } from "@bstudio/contracts";
import { frozen } from "../../../app/testModules.ts";
import { toQueueRows } from "./viewModels.ts";

const attempt = (id: string, edition: string, action: string, state: string, total: number | null) => ({
  id, projectName: "P", edition, action, state, progress: { step: 25, total }, createdAt: "2026-12-30T00:00:00Z",
});

it("keeps the server order and resumes only a cancelled md run", () => {
  const list = frozen({ items: [
    { jobId: "j2", attempt: attempt("a2", "materials", "md", "cancelled", 100) },
    { jobId: "j1", attempt: attempt("a1", "materials", "relax", "cancelled", null) },
  ], nextCursor: null }) as unknown as JobListResponse;
  const base = { projectName: "P", edition: "materials", createdAt: "2026-12-30T00:00:00Z", state: "cancelled", canCancel: false, canRetry: true };
  expect(toQueueRows(list)).toEqual([
    { ...base, attemptId: "a2", action: "md", progress: 0.25, canResume: true },
    { ...base, attemptId: "a1", action: "relax", progress: null, canResume: false },
  ]);
});
