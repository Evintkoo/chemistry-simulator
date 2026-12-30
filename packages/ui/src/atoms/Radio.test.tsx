import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Radio } from "./Radio.tsx";

afterEach(cleanup);

test("picking an option reports its value", async () => {
  const seen: string[] = [];
  const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }, { value: "c", label: "C", disabled: true }];
  const { container } = renderThemed(<Radio name="r" legend="Mode" value="a" options={options} onChange={(v) => seen.push(v)} />);
  const [, b, c] = container.querySelectorAll("input");
  await userEvent.click(b!);
  expect(seen).toEqual(["b"]);
  expect(c!.disabled).toBe(true);
  expect(container.querySelector("legend")!.textContent).toBe("Mode");
});
