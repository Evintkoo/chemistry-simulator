import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Checkbox } from "./Checkbox.tsx";

afterEach(cleanup);

test("space toggles and the label names it", async () => {
  const seen: boolean[] = [];
  const { container } = renderThemed(<Checkbox id="c" label="Keep" checked={false} onChange={(v) => seen.push(v)} />);
  const box = container.querySelector("input")!;
  box.focus();
  await userEvent.keyboard(" ");
  expect(seen).toEqual([true]);
  expect(box.labels![0]!.textContent).toBe("Keep");
});
