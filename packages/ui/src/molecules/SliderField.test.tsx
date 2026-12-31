import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { SliderField } from "./SliderField.tsx";

afterEach(cleanup);

test("slider and field report text, and a changed value says what it was", async () => {
  const seen: string[] = [];
  const { container } = renderThemed(<SliderField label="Temperature" unit="ε/kB" value="2" min={0.1} max={5} step={0.1} help="Higher is hotter." was="1.4" onChange={(v) => seen.push(v)} />);
  const [range, field] = container.querySelectorAll("input");
  expect(field!.labels![0]!.textContent).toBe("Temperature (ε/kB)");
  expect(container.textContent).toContain("was 1.4");
  const described = field!.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent);
  expect(described).toEqual(["Higher is hotter.", "was 1.4"]);
  range!.focus();
  await userEvent.keyboard("{ArrowRight}");
  await userEvent.fill(field!, "1e");
  expect(seen).toEqual(["2.1", "1e"]);
});

test("a text that is not a number is kept and the error is shown", () => {
  const { container } = renderThemed(<SliderField label="Density" value="abc" min={0.05} max={1.1} step={0.05} error="Not a number." onChange={() => {}} />);
  const [range, field] = container.querySelectorAll("input");
  expect(field!.value).toBe("abc");
  expect(range!.value).toBe("0.05");
  expect(container.querySelector('[role="alert"]')!.textContent).toBe("Not a number.");
  expect(field!.getAttribute("aria-invalid")).toBe("true");
});
