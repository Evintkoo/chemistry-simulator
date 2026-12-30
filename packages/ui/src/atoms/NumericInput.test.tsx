import { afterEach, expect, test } from "vitest";
import * as fc from "fast-check";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { NumericInput } from "./NumericInput.tsx";

afterEach(cleanup);

test("a value that overflows is kept and reported", () => {
  const { container } = renderThemed(<NumericInput id="n" rawValue="1e999" onChange={() => {}} />);
  expect(container.querySelector("input")!.value).toBe("1e999");
  expect(container.textContent).toContain("not a finite number");
});

test("arrow keys add the step", async () => {
  const seen: string[] = [];
  const { container } = renderThemed(<NumericInput id="n" rawValue="1.5" step={0.5} onChange={(v) => seen.push(v)} />);
  container.querySelector("input")!.focus();
  await userEvent.keyboard("{ArrowUp}{ArrowDown}");
  expect(seen).toEqual(["2", "1"]);
});

test("arrow keys do nothing while the number is incomplete, which shows after blur", async () => {
  const seen: string[] = [];
  const { container } = renderThemed(<NumericInput id="n" rawValue="1e" step={0.5} onChange={(v) => seen.push(v)} />);
  const input = container.querySelector("input")!;
  input.focus();
  await userEvent.keyboard("{ArrowUp}");
  expect(seen).toEqual([]);
  expect(container.textContent).not.toContain("incomplete number");
  await userEvent.tab();
  await expect.poll(() => container.textContent).toContain("incomplete number");
});

test("the field shows exactly the raw value", () => {
  fc.assert(
    fc.property(fc.string(), (s) => {
      const r = renderThemed(<NumericInput id="n" rawValue={s} onChange={() => {}} />);
      const ok = r.container.querySelector("input")!.value === s.replace(/[\r\n]/g, "");
      r.unmount();
      return ok;
    }),
  );
});
