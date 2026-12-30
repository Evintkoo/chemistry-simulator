import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Divider } from "./Divider.tsx";

afterEach(cleanup);

test("is a separator", () => {
  expect(renderThemed(<Divider />).container.querySelector("hr")).not.toBeNull();
});
