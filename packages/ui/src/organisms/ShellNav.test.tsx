import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ShellNav } from "./ShellNav.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("marks the current page and switches edition", async () => {
  const seen: string[] = [];
  const items = [{ label: "Projects", href: "/", current: true }, { label: "Queue", href: "/jobs", current: false }];
  const { container } = renderThemed(<ShellNav edition="materials" items={items} onEditionChange={(e) => seen.push(e)} />);
  expect([...container.querySelectorAll('[aria-current="page"]')].map((a) => a.textContent)).toEqual(["Projects"]);
  await userEvent.click(button(container, "Quantum")!);
  expect(seen).toEqual(["quantum"]);
});
