import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ProvenancePanel } from "./ProvenancePanel.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("copies copyable values and lists artifacts", async () => {
  const { container } = renderThemed(
    <ProvenancePanel
      entries={[{ label: "Seed", value: "42", copyable: true }, { label: "Units", value: "reduced" }]}
      artifacts={[{ name: "thermo.bsar", bytes: 128, sha256: "abc", href: "/x" }]}
    />,
  );
  expect(container.querySelectorAll("button")).toHaveLength(1);
  await userEvent.click(button(container, "Copy")!);
  expect(await navigator.clipboard.readText()).toBe("42");
  expect([...container.querySelectorAll("tbody td")].map((td) => td.textContent)).toEqual(["thermo.bsar", "128", "abc"]);
  expect(container.querySelector("tbody a")!.getAttribute("href")).toBe("/x");
});
