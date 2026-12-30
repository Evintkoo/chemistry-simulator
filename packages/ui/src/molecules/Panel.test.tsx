import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Panel } from "./Panel.tsx";

afterEach(cleanup);

test("is a region named by its title", () => {
  const { container } = renderThemed(<Panel title="Energy" actions={<button type="button">CSV</button>}>body</Panel>);
  expect(container.querySelector("section")!.getAttribute("aria-label")).toBe("Energy");
  expect(container.querySelector("h2")!.textContent).toBe("Energy");
  expect(container.textContent).toContain("CSVbody");
});
