import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Label } from "./Label.tsx";

afterEach(cleanup);

test("points at its control", () => {
  const { container } = renderThemed(<><Label htmlFor="x">Name</Label><input id="x" /></>);
  expect(container.querySelector("input")!.labels![0]!.textContent).toBe("Name");
});
