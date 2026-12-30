import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ViewportToolbar } from "./ViewportToolbar.tsx";

afterEach(cleanup);

test("actions report their id; disabled ones do nothing", () => {
  const seen: string[] = [];
  const { container } = renderThemed(
    <ViewportToolbar actions={[{ id: "reset", label: "Reset view", icon: "⟲", pressed: true }, { id: "cell", label: "Cell", icon: "▢", disabled: true }]} onAction={(id) => seen.push(id)} />,
  );
  const [reset, cell] = container.querySelectorAll("button");
  expect(reset!.getAttribute("aria-pressed")).toBe("true");
  reset!.click();
  cell!.click();
  expect(seen).toEqual(["reset"]);
});
