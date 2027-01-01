import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { deletedProject, liveProject } from "../testdata/organisms.ts";
import { ProjectList } from "./ProjectList.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

const calls: unknown[][] = [];
const show = (items = [liveProject]) => {
  calls.length = 0;
  return renderThemed(
    <ProjectList
      items={items}
      retentionDays={30}
      onOpen={(...a) => calls.push(["open", ...a])}
      onRename={(...a) => calls.push(["rename", ...a])}
      onDuplicate={(...a) => calls.push(["duplicate", ...a])}
      onArchive={(...a) => calls.push(["archive", ...a])}
      onDelete={(...a) => calls.push(["delete", ...a])}
      onRestore={(...a) => calls.push(["restore", ...a])}
    />,
  ).container;
};

test("open, rename, duplicate and archive", async () => {
  const container = show();
  await userEvent.click(button(container, "Argon melt")!);
  await userEvent.click(button(container, "Rename")!);
  await userEvent.fill(container.querySelector("input")!, "new");
  await userEvent.keyboard("{Enter}");
  await userEvent.click(button(container, "Duplicate")!);
  await userEvent.click(button(container, "Archive")!);
  expect(calls).toEqual([["open", "p1"], ["rename", "p1", "new"], ["duplicate", "p1"], ["archive", "p1", true]]);
});

test("delete asks first, naming the project and the restore days", async () => {
  const container = show();
  await userEvent.click(button(container, "Delete")!);
  const dialog = container.querySelector("dialog")!;
  expect(dialog.textContent).toContain("Argon melt");
  expect(dialog.textContent).toContain("30 days");
  expect(calls).toEqual([]);
  await userEvent.click(button(dialog, "Delete")!);
  expect(calls).toEqual([["delete", "p1"]]);
});

test("a deleted project shows the purge date and restore only", async () => {
  const container = show([deletedProject]);
  expect(container.querySelector("time")!.getAttribute("datetime")).toBe("2027-01-29T00:00:00Z");
  expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Restore"]);
  await userEvent.click(button(container, "Restore")!);
  expect(calls).toEqual([["restore", "p2"]]);
});

test("the menu holds the actions, closes with Escape and shows the summary", async () => {
  const none = () => {};
  const { container } = renderThemed(
    <ProjectList menu summaries={new Map([["p1", "Total energy -1.1"]])} items={[liveProject]} retentionDays={30}
      onOpen={none} onRename={none} onDuplicate={none} onArchive={none} onDelete={none} onRestore={none} />,
  );
  expect(container.textContent).toContain("Total energy -1.1");
  const menu = container.querySelector("details")!;
  expect(button(container, "Rename")!.checkVisibility()).toBe(false);
  await userEvent.click(menu.querySelector("summary")!);
  expect(button(container, "Rename")!.checkVisibility()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(menu.open).toBe(false);
  expect(document.activeElement).toBe(menu.querySelector("summary"));
});

test("rows of both kinds, archived ones, a cancelled rename and an empty name", async () => {
  const container = show([{ ...liveProject, edition: "quantum", archivedAt: "2026-12-30T00:00:00Z" }]);
  expect(container.textContent).toContain("Quantum");
  expect(container.textContent).toContain("Archived");
  await userEvent.click(button(container, "Unarchive")!);
  await userEvent.click(button(container, "Rename")!);
  await userEvent.fill(container.querySelector("input")!, "  ");
  await userEvent.keyboard("{Enter}");
  await userEvent.click(button(container, "Cancel")!);
  expect(container.querySelector("input")).toBeNull();
  expect(calls).toEqual([["archive", "p1", false]]);
});

test("the menu closes when focus leaves it, and other keys leave it open", async () => {
  const none = () => {};
  const { container } = renderThemed(
    <>
      <ProjectList menu items={[liveProject]} retentionDays={30} onOpen={none} onRename={none} onDuplicate={none} onArchive={none} onDelete={none} onRestore={none} />
      <button type="button">Elsewhere</button>
    </>,
  );
  const menu = container.querySelector("details")!;
  const summary = menu.querySelector("summary")!;
  summary.focus();
  await userEvent.keyboard("{Escape}");
  await userEvent.click(summary);
  await userEvent.keyboard("a");
  button(container, "Rename")!.focus();
  expect(menu.open).toBe(true);
  button(container, "Elsewhere")!.focus();
  expect(menu.open).toBe(false);
});

test("no projects says so", () => {
  expect(show([]).textContent).toContain("No projects");
});
