import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ModelCapabilityPicker } from "./ModelCapabilityPicker.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("shows reasons and reports the choice", async () => {
  const seen: string[] = [];
  const options = [{ value: "rhf", label: "RHF", reason: "Closed shell only" }, { value: "uhf", label: "UHF", reason: "Open shell" }];
  const { container } = renderThemed(<ModelCapabilityPicker options={options} value="rhf" onChange={(v) => seen.push(v)} />);
  expect(container.textContent).toContain("Closed shell only");
  expect(container.textContent).toContain("Open shell");
  await userEvent.click(container.querySelectorAll("input")[1]!);
  expect(seen).toEqual(["uhf"]);
});
