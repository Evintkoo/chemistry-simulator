import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { NetworkStatus } from "./NetworkStatus.tsx";

afterEach(cleanup);

test("stale shows the last confirmed time", () => {
  const text = renderThemed(<NetworkStatus status="stale" lastConfirmedAt={0} />).container.textContent!;
  expect(text).toContain("Stale");
  expect(text).toContain(new Date(0).toLocaleTimeString());
});

test.each([
  ["live", "Live"],
  ["polling", "Polling"],
  ["offline", "Offline"],
] as const)("%s", (status, word) => {
  expect(renderThemed(<NetworkStatus status={status} lastConfirmedAt={null} />).container.textContent).toBe(word);
});
