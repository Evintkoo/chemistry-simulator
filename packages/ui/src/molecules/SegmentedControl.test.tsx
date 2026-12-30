import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { SegmentedControl } from "./SegmentedControl.tsx";

afterEach(cleanup);

test("a click and the arrow keys change the value", async () => {
  const seen: string[] = [];
  const options = [{ value: "1", label: "1x" }, { value: "4", label: "4x" }, { value: "0", label: "Full speed" }];
  const { container } = renderThemed(<SegmentedControl label="Speed" value="1" options={options} onChange={(v) => seen.push(v)} />);
  expect(container.querySelector("legend")!.textContent).toBe("Speed");
  await userEvent.click(container.querySelectorAll("input")[1]!);
  container.querySelector("input")!.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(seen).toEqual(["4", "4"]);
});
