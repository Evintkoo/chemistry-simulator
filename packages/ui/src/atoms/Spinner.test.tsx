import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Spinner } from "./Spinner.tsx";

afterEach(cleanup);

test("has an accessible name", () => {
  expect(renderThemed(<Spinner label="Loading" />).container.querySelector('[role="status"]')!.textContent).toBe("Loading");
});
