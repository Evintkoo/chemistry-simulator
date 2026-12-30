import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Select } from "./Select.tsx";

afterEach(cleanup);

test("choosing an option reports its value", async () => {
  const seen: string[] = [];
  const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
  const { container } = renderThemed(<Select id="s" value="a" options={options} onChange={(v) => seen.push(v)} />);
  await userEvent.selectOptions(container.querySelector("select")!, "b");
  expect(seen).toEqual(["b"]);
});
