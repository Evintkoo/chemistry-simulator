import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { SimulationList, SimulationRow, type SimulationRun } from "./SimulationRow.tsx";

afterEach(cleanup);

const when = { iso: "2026-12-30T10:00:00Z", text: "30 Dec, 17:00" };

test("a row names the simulation, links to it and shows its setup, chip and time", async () => {
  const seen: unknown[] = [];
  const { container } = renderThemed(
    <SimulationList label="Today">
      <SimulationRow name="Crystal melting" href="/materials/projects/p" setupLine="Molecular dynamics · 256 atoms · T 1.4" chip={<span>Accepted</span>} when={when}
        selection={{ selected: false, onChange: (v) => seen.push(v) }} menu={[{ id: "d", label: "Delete", onSelect: () => seen.push("delete") }]} />
    </SimulationList>,
  );
  expect(container.querySelector("ul")!.getAttribute("aria-label")).toBe("Today");
  expect(container.querySelector("a")!.getAttribute("href")).toBe("/materials/projects/p");
  expect(container.textContent).toContain("Molecular dynamics · 256 atoms · T 1.4Accepted30 Dec, 17:00");
  await userEvent.click(container.querySelector('input[aria-label="Select Crystal melting"]')!);
  await userEvent.click(container.querySelector('button[aria-label="Actions for Crystal melting"]')!);
  await userEvent.click(container.querySelector(".ui-popmenu-list button")!);
  expect(seen).toEqual([true, "delete"]);
});

test("expanding shows each run with only the actions it allows", async () => {
  const seen: string[] = [];
  const run: SimulationRun = { id: "a", title: "Run 2", setupLine: "T 1.4", chip: "Stopped", when, href: "/materials/runs/a", onContinue: () => seen.push("continue") };
  const element = (open: boolean, runs: readonly SimulationRun[] | null) => (
    <SimulationList label="Today">
      <SimulationRow name="Gas" href="/g" expand={{ open, runs, onToggle: (v) => seen.push(`open ${v}`) }} />
    </SimulationList>
  );
  const r = renderThemed(element(false, null));
  await userEvent.click(r.container.querySelector('button[aria-label="Runs of Gas"]')!);
  r.rerender(element(true, null));
  expect(r.container.textContent).toContain("Reading the runs");
  r.rerender(element(true, []));
  expect(r.container.textContent).toContain("Not run yet.");
  r.rerender(element(true, [run]));
  const actions = [...r.container.querySelectorAll(".ui-sim-actions > *")];
  expect(actions.map((a) => a.textContent)).toEqual(["Open Run 2", "Continue"]);
  await userEvent.click(actions[1]!);
  expect(seen).toEqual(["open true", "continue"]);
});

test("renaming saves the trimmed name and Escape gives up", async () => {
  const seen: string[] = [];
  const { container } = renderThemed(
    <SimulationList label="Today">
      <SimulationRow name="Gas" href="/g" rename={{ onSave: (n) => seen.push(n), onCancel: () => seen.push("cancel") }} />
    </SimulationList>,
  );
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Simulation name"]')!;
  await userEvent.fill(input, "  Hot gas  ");
  await userEvent.keyboard("{Enter}{Escape}");
  expect(seen).toEqual(["Hot gas", "cancel"]);
});

test("an empty new name is not saved", async () => {
  const saved: string[] = [];
  const { container } = renderThemed(
    <SimulationList label="Today">
      <SimulationRow name="Gas" href="/g" rename={{ onSave: (n) => saved.push(n), onCancel: () => {} }} />
    </SimulationList>,
  );
  const input = container.querySelector<HTMLInputElement>('input:not([type="checkbox"])')!;
  await userEvent.fill(input, "  ");
  await userEvent.keyboard("{Enter}");
  expect(saved).toEqual([]);
});
