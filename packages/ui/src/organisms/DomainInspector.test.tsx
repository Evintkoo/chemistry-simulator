import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { DomainInspector } from "./DomainInspector.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("renders every row with its unit and every limit", () => {
  const { container } = renderThemed(
    <DomainInspector title="Cell" limits={["At most 32768 atoms"]} sections={[{ id: "s", title: "Box", rows: [{ label: "Length", value: "10.5", unit: "sigma" }, { label: "Atoms", value: "108" }] }]} />,
  );
  expect([...container.querySelectorAll("dd")].map((d) => d.textContent)).toEqual(["10.5 sigma", "108"]);
  expect(container.textContent).toContain("At most 32768 atoms");
});
