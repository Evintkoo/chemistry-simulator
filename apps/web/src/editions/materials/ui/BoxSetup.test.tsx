import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { starterMc, starterNve, starterRelax } from "../model/templates.ts";
import type { BoxSetup as Setup } from "../model/setup.ts";
import { BoxSetup, type BoxSetupProps } from "./BoxSetup.tsx";

afterEach(cleanup);

const start: Setup = { raw: starterNve, atoms: 256, density: "0.8", hand: false };
let now: Setup = start;
const acts: string[] = [];

type Over = Partial<Omit<BoxSetupProps, "setup" | "onChange">> & { readonly setup?: Setup };
function Form(over: Over) {
  const [setup, set] = useState(over.setup ?? start);
  now = setup;
  return (
    <BoxSetup was={{}} problems={{}} primary={null} secondary={null} busy={false} blocked={null} note={null} estimate={null} atomsHref="/atoms"
      preview={null} running={false} onUndo={() => acts.push("undo")} onAct={(a) => acts.push(a)} {...over} setup={setup}
      onChange={(next) => { now = next; set(next); }} />
  );
}
const show = (over: Over = {}) => { acts.length = 0; return render(<Form {...over} />); };
const more = () => userEvent.click(page.getByText("More settings"));
const box = (name: string) => page.getByRole("textbox", { name, exact: true });

it("changes the method, temperature, density, atoms and run length", async () => {
  show();
  await userEvent.click(page.getByRole("radio", { name: "Hot" }));
  expect(now.raw.temperature).toBe("2.5");
  await userEvent.fill(box("Starting temperature (ε/kB)"), "1.1");
  await userEvent.fill(box("Density (atoms per σ³)"), "0.5");
  await userEvent.click(page.getByRole("button", { name: "More: Atoms" }));
  await userEvent.click(page.getByRole("radio", { name: "Long" }));
  expect([now.raw.temperature, now.density, now.atoms, now.raw.steps]).toEqual(["1.1", "0.5", 500, "100000"]);
  await userEvent.fill(box("Run length (steps)"), "30000");
  expect(now.raw.steps).toBe("30000");
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Method" }), "mc");
  await userEvent.fill(box("Temperature (ε/kB)"), "0.9");
  expect([now.raw.ensemble, now.raw.temperature]).toEqual(["mc", "0.9"]);
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Method" }), "relax");
  expect(page.getByRole("textbox", { name: /temperature \(ε/i }).query()).toBeNull();
});

it("sets every further setting of a run of atoms in motion", async () => {
  show({ estimate: <p>Estimate</p> });
  await more();
  for (const name of ["Atom width σ", "Attraction strength ε", "Cutoff (σ)", "Seed", "Timestep (τ)", "Warmup", "Thermodynamics stride",
    "Trajectory stride", "Verlet skin (σ)", "Memory budget (MiB)"]) await userEvent.fill(box(name), "3");
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Cutoff treatment" }), "truncate");
  await userEvent.click(page.getByRole("checkbox", { name: "Remove center of mass motion" }));
  await userEvent.selectOptions(page.getByRole("combobox", { name: "Neighbor search" }), "direct");
  expect(page.getByRole("textbox", { name: "Verlet skin (σ)" }).query()).toBeNull();
  expect([now.raw.dt, now.raw.cutoffMode, now.raw.removeCom, now.raw.neighbors]).toEqual(["3", "truncate", false, "direct"]);
  await expect.element(page.getByRole("link", { name: "Edit atoms…" })).toHaveAttribute("href", "/atoms");
  await expect.element(page.getByText("Estimate")).toBeVisible();
});

it("offers the settings of the other methods", async () => {
  show({ setup: { ...start, raw: starterMc } });
  await more();
  await userEvent.click(page.getByRole("checkbox", { name: "Tune the move size during warmup" }));
  await userEvent.fill(box("Initial move size (σ)"), "0.2");
  expect([now.raw.tuneMoves, now.raw.initialStep]).toEqual([false, "0.2"]);
  cleanup();
  show({ setup: { ...start, raw: starterRelax } });
  await more();
  await expect.element(box("Force tolerance (ε/σ)")).toBeVisible();
  await expect.element(box("Energy tolerance (ε)")).toBeVisible();
});

it("replaces atoms edited by hand with the nearest lattice", async () => {
  show({ setup: { ...start, hand: true, atoms: 700 } });
  await expect.element(page.getByText("These atoms were edited by hand.")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Replace with a lattice" }));
  expect([now.hand, now.atoms]).toEqual([false, 864]);
  cleanup();
  show({ setup: { ...start, hand: true, atoms: 300 } });
  await userEvent.click(page.getByRole("button", { name: "Replace with a lattice" }));
  expect(now.atoms).toBe(256);
});

it("marks what changed and what is wrong, and opens More settings for a problem in it", async () => {
  show({
    was: { method: "Settle", length: "10000", dt: "0.002", cutoffMode: "truncate", temperature: "1.4" },
    problems: { dt: "Too large", cutoffMode: "Unknown", length: "Too short", "": "Something else is wrong", other: "And this", density: "Too dense" },
    preview: { shown: false, onToggle: () => acts.push("preview") },
  });
  await expect.element(page.getByText("More settings (2 to fix)")).toBeVisible();
  for (const text of ["Method · was Settle", "Run length (steps) · was 10000", "Timestep (τ) · was 0.002", "Cutoff treatment · was truncate",
    "Too short", "Too large", "Too dense", "Something else is wrong", "And this"]) await expect.element(page.getByText(text)).toBeVisible();
  await expect.element(page.getByText("Changes apply to a new run. The picture still shows the run with the old values.")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Show the new start" }));
  await userEvent.click(page.getByRole("button", { name: "Undo changes" }));
  expect(acts).toEqual(["preview", "undo"]);
  cleanup();
  show({ was: { atoms: "256" }, preview: { shown: true, onToggle: () => {} }, running: true });
  await expect.element(page.getByText("The picture shows the new start. The run goes on in the background.")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Show the run" })).toBeVisible();
  cleanup();
  show({ was: { atoms: "256" }, preview: { shown: true, onToggle: () => {} } });
  await expect.element(page.getByText("The picture shows the new start.", { exact: true })).toBeVisible();
});

it("offers the actions the page allows and says why nothing can run", async () => {
  show({ primary: "stop", secondary: "keep", note: "About 17 s", blocked: "Server not reachable" });
  await expect.element(page.getByRole("button", { name: "Stop and run with changes" })).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(page.getByRole("button", { name: "Keep" }));
  await expect.element(page.getByText("The stopped run is kept as partial.")).toBeVisible();
  await expect.element(page.getByText("About 17 s")).toBeVisible();
  cleanup();
  show({ primary: "again", secondary: "after" });
  await userEvent.click(page.getByRole("button", { name: "Run again" }));
  await userEvent.click(page.getByRole("button", { name: "Run after this one" }));
  expect(acts).toEqual(["again", "after"]);
  cleanup();
  show({ secondary: "update", busy: true });
  await expect.element(page.getByRole("button", { name: "Update queued run" })).toHaveAttribute("aria-disabled", "true");
});
