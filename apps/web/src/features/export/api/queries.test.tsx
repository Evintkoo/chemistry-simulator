import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { exportResponse } from "../../../../../../tests/web/fixtures.ts";
import { useApi } from "../../../app/providers.tsx";
import { cleanupApp, renderApp, sent } from "../../../app/testdata/app.tsx";
import { useExport } from "./queries.ts";

afterEach(cleanupApp);

let held: ReturnType<typeof useExport>;
function Probe() {
  held = useExport(useApi());
  return <p>{held.status} {held.href ? "linked" : "unlinked"}</p>;
}

it("repeats a 503 with one key, then polls from queued to succeeded", async () => {
  const problem = { type: "about:blank", title: "t", status: 503, code: "unavailable", detail: "d", traceId: "tr", recoverable: true, issues: [] };
  const queued = { ...exportResponse, state: "queued" as const, sha256: null, bytes: null, expiresAt: null };
  const app = await renderApp(<Probe />, {
    "POST /api/v1/exports": [{ status: 503, json: problem }, { status: 202, json: queued }],
    [`GET /api/v1/exports/${queued.id}`]: [{ status: 200, json: { ...exportResponse, state: "succeeded" } }],
  });
  await held.start(["a"]);
  await expect.poll(() => held.error?.code).toBe("unavailable");
  await held.start(["a"]);
  await expect.element(page.getByText("succeeded linked")).toBeVisible();
  const [first, second] = await sent(app, "POST", "/api/v1/exports") as { headers?: Record<string, string> }[];
  expect(second?.headers?.["idempotency-key"]).toBe(first?.headers?.["idempotency-key"]);
});

let choose: (of: string) => void;
function Chosen() {
  const [of, setOf] = useState("a,b");
  choose = setOf;
  held = useExport(useApi(), of);
  return <p>{held.status} {held.href ? "linked" : "unlinked"}</p>;
}

it("offers an export only beside what it was made from", async () => {
  await renderApp(<Chosen />, {
    "POST /api/v1/exports": [{ status: 202, json: { ...exportResponse, state: "succeeded" } }],
    [`GET /api/v1/exports/${exportResponse.id}`]: [{ status: 200, json: { ...exportResponse, state: "succeeded" } }],
  });
  await held.start(["a", "b"]);
  await expect.element(page.getByText("succeeded linked")).toBeVisible();
  choose("a,c");
  await expect.element(page.getByText("idle unlinked")).toBeVisible();
});
