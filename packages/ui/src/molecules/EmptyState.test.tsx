import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { EmptyState } from "./EmptyState.tsx";

afterEach(cleanup);

test("shows title, body and action", () => {
  const text = renderThemed(<EmptyState title="No runs" body="Submit one." action={<button type="button">New</button>} />).container.textContent!;
  expect(text).toBe("No runsSubmit one.New");
});
