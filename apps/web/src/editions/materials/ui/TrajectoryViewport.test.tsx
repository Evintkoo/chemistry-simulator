import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { TrajectoryViewport, type TrajectoryViewportProps } from "./TrajectoryViewport.tsx";
import { positions, scene } from "./testdata/frame.ts";

afterEach(cleanup);

const calls: unknown[] = [];
const props: TrajectoryViewportProps = {
  scene, positions, validity: "accepted", selectedIds: [], unwrapped: false, mode: "euclidean", distance: null,
  onSelect: (ids) => calls.push(ids), onUnwrap: (v) => calls.push(v), onMode: (m) => calls.push(m),
  onExportTable: () => calls.push("table"), readouts: <span>readouts</span>, transport: <span>transport</span>,
};

it("selects atoms by id, toggles unwrap and mode, and exports", async () => {
  calls.length = 0;
  renderThemed(<TrajectoryViewport {...props} />);
  await page.getByLabelText("First atom").fill("2");
  await page.getByRole("checkbox", { name: "Show atoms leaving the box" }).click();
  await page.getByLabelText("Distance mode").selectOptions("minimum_image");
  await page.getByRole("button", { name: "Download CSV" }).click();
  expect(calls).toEqual([[2], true, "minimum_image", "table"]);
});

it("shows the measured distance with its full value and validity", async () => {
  const view = renderThemed(<TrajectoryViewport {...props} selectedIds={[1, 2]} distance={Math.SQRT2} validity="partial" />);
  expect(view.container.querySelector('[data-testid="distance"]')?.getAttribute("data-value")).toBe(String(Math.SQRT2));
  expect(view.container.textContent).toContain("Partial");
  await expect.element(page.getByLabelText("Second atom")).toHaveValue("2");
});

it("picks atoms in the view, keeping the last two, and gives a PNG of the frame", async () => {
  calls.length = 0;
  const capture = { current: null as (() => Promise<Blob>) | null };
  const view = renderThemed(<TrajectoryViewport {...props} selectedIds={[1, 2]} captureRef={capture} />);
  // The first picture with software graphics under load can take a long time.
  await expect.poll(() => capture.current, { timeout: 60_000 }).not.toBeNull();
  view.container.querySelector<HTMLElement>(".bsim-stage")!.focus();
  await userEvent.keyboard("]");
  await userEvent.keyboard("{Escape}");
  const third = scene.atoms[2]?.id;
  expect(calls).toEqual([third === undefined ? [2, 1] : [2, third], []]);
  expect((await capture.current!()).type).toBe("image/png");
}, 120_000);

it("says what to do until two atoms are chosen, and names the distance modes in plain words", async () => {
  const view = renderThemed(<TrajectoryViewport {...props} />);
  const said = () => view.container.querySelector('.ui-box [role="status"]')!.textContent;
  expect(said()).toBe("Click two atoms to measure their distance, or type their numbers.");
  view.rerender(<TrajectoryViewport {...props} selectedIds={[2]} />);
  expect(said()).toBe("Atom 2 is chosen. Click a second atom.");
  view.rerender(<TrajectoryViewport {...props} selectedIds={[1, 2]} distance={2} />);
  expect(said()).toContain("From atom 1 to atom 2");
  const modes = [...view.container.querySelectorAll("#measure-mode option")].map((o) => o.textContent);
  expect(modes).toEqual(["Straight line", "Shortest way, across the walls"]);
});

it("empties the fields when the selection is cleared from outside", async () => {
  const view = renderThemed(<TrajectoryViewport {...props} selectedIds={[1, 2]} />);
  await expect.element(page.getByLabelText("Second atom")).toHaveValue("2");
  view.rerender(<TrajectoryViewport {...props} selectedIds={[]} />);
  await expect.element(page.getByLabelText("First atom")).toHaveValue("");
});
