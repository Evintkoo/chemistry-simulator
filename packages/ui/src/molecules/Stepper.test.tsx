import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { SliderField } from "./SliderField.tsx";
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

test("a press below a field in use lands: leaving the field moves nothing", async () => {
  const seen: number[] = [];
  const { container } = renderThemed(
    <>
      <SliderField label="Temperature" value="1.4" min={0.1} max={5} step={0.1} help="Higher is hotter." onChange={() => {}} />
      <Stepper label="Atoms" value={256} options={[256, 500]} help="More atoms take longer." onChange={(v) => seen.push(v)} />
    </>,
  );
  const more = container.querySelector<HTMLButtonElement>('button[aria-label="More: Atoms"]')!;
  await userEvent.click(container.querySelector('input[inputmode="decimal"]')!);
  const before = more.getBoundingClientRect().top;
  await userEvent.click(more);
  expect(seen).toEqual([500]);
  expect(more.getBoundingClientRect().top).toBe(before);
});

test("names what it says about itself: help, what is wrong and the value it had", () => {
  const { container } = renderThemed(<Stepper label="Atoms" value={256} options={[256, 500]} help="More atoms take longer." error="Too few" was="500" onChange={() => {}} />);
  const group = container.querySelector('[role="group"]')!;
  expect(group.getAttribute("aria-describedby")!.split(" ")).toHaveLength(3);
  expect(container.querySelector('[role="alert"]')!.textContent).toContain("Too few");
});
