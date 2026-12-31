import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Menu } from "./Menu.tsx";

afterEach(cleanup);

test("shows the actions, runs one and closes; Escape returns focus", async () => {
  const seen: string[] = [];
  const { container } = renderThemed(
    <Menu label="Actions for Water" items={[{ id: "r", label: "Rename", onSelect: () => seen.push("rename") }, { id: "h", label: "History", href: "#h" }, { id: "d", label: "Delete", danger: true, disabled: true }]} />,
  );
  const trigger = container.querySelector("button")!;
  expect(trigger.getAttribute("aria-label")).toBe("Actions for Water");
  await userEvent.click(trigger);
  expect([...container.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Rename", "History", "Delete"]);
  await userEvent.click(container.querySelector("li button")!);
  expect(seen).toEqual(["rename"]);
  expect(container.querySelector("ul")).toBeNull();
  await userEvent.click(trigger);
  await userEvent.keyboard("{Tab}{Escape}");
  expect(container.querySelector("ul")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test("a list that would stick out turns to the other side", async () => {
  const { container } = renderThemed(<Menu label="Menu" items={[{ id: "r", label: "A rather long action name" }]} />);
  await userEvent.click(container.querySelector("button")!);
  expect(container.querySelector("ul")!.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
});
