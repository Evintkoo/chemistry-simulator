import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Skeleton } from "./Skeleton.tsx";

afterEach(cleanup);

test("has an accessible name", () => {
  expect(renderThemed(<Skeleton label="Loading" />).container.querySelector('[role="status"]')!.textContent).toBe("Loading");
});
