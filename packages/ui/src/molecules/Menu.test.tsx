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

test("closes on a press outside, on leaving and on following a link; a start list turns back inside", async () => {
  const { container } = renderThemed(
    <>
      <div style={{ position: "fixed", right: 0, top: 40 }}><Menu label="More" align="start" items={[{ id: "h", label: "A rather long link name here", href: "#here", current: true }]} /></div>
      <button type="button">Elsewhere</button>
    </>,
  );
  const trigger = container.querySelector("button")!;
  const elsewhere = [...container.querySelectorAll("button")].find((b) => b.textContent === "Elsewhere")!;
  const closed = () => expect.poll(() => container.querySelector("ul")).toBeNull();
  await userEvent.click(trigger);
  await expect.poll(() => container.querySelector(".ui-popmenu")!.getAttribute("data-align")).toBe("end");
  await userEvent.click(container.querySelector("ul")!);
  await userEvent.click(elsewhere);
  await closed();
  await userEvent.click(trigger);
  container.querySelector("a")!.focus();
  elsewhere.focus();
  await closed();
  await userEvent.click(trigger);
  await userEvent.click(container.querySelector("a")!);
  await closed();
});

test("closes on a press that lands on nothing", async () => {
  const { container } = renderThemed(<Menu label="More" items={[{ id: "r", label: "Rename" }]} />);
  await userEvent.click(container.querySelector("button")!);
  container.querySelector("ul")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(container.querySelector("ul")).not.toBeNull();
  document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  await expect.poll(() => container.querySelector("ul")).toBeNull();
});
