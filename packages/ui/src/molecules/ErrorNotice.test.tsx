import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ErrorNotice } from "./ErrorNotice.tsx";

afterEach(cleanup);

test("shows title, code, trace and issues, and retries once", async () => {
  let retries = 0;
  const { container } = renderThemed(
    <ErrorNotice title="Could not submit" code="queue_full" traceId="tr1" issues={[{ path: "/a", code: "c", message: "Queue is full" }]} onRetry={() => (retries += 1)} />,
  );
  for (const text of ["Could not submit", "queue_full", "tr1", "Queue is full"]) expect(container.textContent).toContain(text);
  await userEvent.click(container.querySelector("button")!);
  expect(retries).toBe(1);
});

test("no trace line without a trace id", () => {
  expect(renderThemed(<ErrorNotice title="t" code="network" traceId={null} />).container.textContent).not.toContain("Trace");
});
