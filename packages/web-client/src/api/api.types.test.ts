import type { JobsQuery, PutDraftRequest, RerunRequest, SubmitJobRequest } from "@bstudio/contracts";
import { expectTypeOf, it } from "vitest";
import type { Api, CallOptions, KeyedOptions, MatchOptions } from "./endpoints.ts";

// Checked by tsc: path parameters, then query, then body, then options.
it("argument order is the route order", () => {
  expectTypeOf<Parameters<Api["getDraft"]>>().toEqualTypeOf<[pid: string, o?: CallOptions]>();
  expectTypeOf<Parameters<Api["putDraft"]>>().toEqualTypeOf<[pid: string, body: PutDraftRequest, o: MatchOptions]>();
  expectTypeOf<Parameters<Api["listJobs"]>>().toEqualTypeOf<[query: JobsQuery, o?: CallOptions]>();
  expectTypeOf<Parameters<Api["submitJob"]>>().toEqualTypeOf<[pid: string, body: SubmitJobRequest, o: KeyedOptions]>();
  expectTypeOf<Parameters<Api["retryAttempt"]>>().toEqualTypeOf<[aid: string, o: KeyedOptions & RerunRequest]>();
});
