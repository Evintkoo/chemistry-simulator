import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Stepper } from "./Stepper.tsx";

afterEach(cleanup);

test("steps through the allowed values and stops at the ends", async () => {
  const seen: number[] = [];
  const element = (value: number) => <Stepper label="Atoms" value={value} options={[256, 500, 864]} onChange={(v) => seen.push(v)} />;
  const r = renderThemed(element(256));
  const [fewer, more] = r.container.querySelectorAll("button");
  expect(fewer!.disabled).toBe(true);
  await userEvent.click(more!);
  r.rerender(element(600));
  await userEvent.click(fewer!);
  await userEvent.click(more!);
  expect(seen).toEqual([500, 500, 864]);
  expect(r.container.querySelector('[role="group"]')!.textContent).toContain("Atoms");
});
