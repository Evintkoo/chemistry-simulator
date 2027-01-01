import { expect, it } from "vitest";
import { projectDetail, projectDraft, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { structureFlow } from "./projectFlow.ts";

it("reads the newest revision and the draft", () => {
  const flow = structureFlow("p");
  const ok = (value: unknown) => ({ ok: true as const, value });
  const newest = { ...projectDetail.structures[0]!, id: "new", createdAt: "2099-01-01T00:00:00Z" };
  const project = { ...projectDetail, structures: [newest, ...projectDetail.structures] };
  expect(flow([])).toEqual({ effect: { call: "getProject", args: ["p"] } });
  expect(flow([ok(project)])).toEqual({ effect: { call: "getStructure", args: ["new"] } });
  expect(flow([ok(project), ok(structureRevision)])).toEqual({ effect: { call: "getDraft", args: ["p"] } });
  expect(flow([ok(project), ok(structureRevision), ok(projectDraft)])).toEqual({ done: { base: structureRevision, draft: projectDraft } });
  expect(flow([ok({ ...project, structures: [] })])).toEqual({ effect: { call: "getDraft", args: ["p"] } });
  expect(flow([ok({ ...project, structures: [] }), ok(projectDraft)])).toEqual({ done: { base: null, draft: projectDraft } });
});

it("stops when a later read fails", () => {
  const error = { code: "not_found" as const, status: 404, traceId: "t", message: "gone", recoverable: false, issues: [] };
  expect(structureFlow("p")([{ ok: true, value: projectDetail }, { ok: false, error }])).toEqual({ error });
});
