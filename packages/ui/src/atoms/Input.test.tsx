import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Input } from "./Input.tsx";

afterEach(cleanup);

test("typing reports the new string", async () => {
  const seen: string[] = [];
  const { container } = renderThemed(<><label htmlFor="i">Name</label><Input id="i" value="" onChange={(v) => seen.push(v)} /></>);
  await userEvent.type(container.querySelector("input")!, "a");
  expect(seen).toEqual(["a"]);
});

test("read only and invalid are exposed", () => {
  const input = renderThemed(<Input id="i" value="x" readOnly invalid describedBy="d" onChange={() => {}} />).container.querySelector("input")!;
  expect([input.readOnly, input.getAttribute("aria-invalid"), input.getAttribute("aria-describedby")]).toEqual([true, "true", "d"]);
});
