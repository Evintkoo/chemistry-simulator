import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../ui/src/testdata/render.tsx";
import { atom, scene } from "../viewer/testdata/atoms.ts";
import { StructureEditor } from "./StructureEditor.tsx";

afterEach(cleanup);

function mount(patch: { saveState?: "saved" | "conflict"; canUndo?: boolean; canRedo?: boolean } = {}) {
  const calls: string[] = [];
  const record = (name: string) => () => void calls.push(name);
  const { container } = renderThemed(
    <StructureEditor
      label="Structure"
      scene={scene([atom(1)])}
      selectedIds={[]}
      onSelect={() => {}}
      rows={[{ id: 1, species: "Ar", raw: ["0", "0", "0"] }]}
      unit="sigma"
      readOnly={false}
      errors={{}}
      onEdit={() => {}}
      saveState={patch.saveState ?? "saved"}
      canUndo={patch.canUndo ?? true}
      canRedo={patch.canRedo ?? true}
      onUndo={record("undo")}
      onRedo={record("redo")}
      onSave={record("save")}
      onReload={record("reload")}
    />,
  );
  const button = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;
  return { container, calls, button };
}

it("undoes and redoes by keyboard and button, but not inside a text field", async () => {
  const { container, calls, button } = mount();
  button("Undo").focus();
  await userEvent.keyboard("{Control>}z{/Control}");
  await userEvent.keyboard("{Meta>}z{/Meta}");
  await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  await userEvent.keyboard("{Control>}y{/Control}");
  await userEvent.click(button("Redo"));
  expect(calls).toEqual(["undo", "undo", "redo", "redo", "redo"]);
  calls.length = 0;
  container.querySelector("input")!.focus();
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(calls).toEqual([]);
});

it("saves with Ctrl+S and leaves Ctrl+F alone", () => {
  const { calls, button } = mount();
  const press = (key: string) => {
    const event = new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true });
    button("Save").dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(press("s")).toBe(true);
  expect(press("f")).toBe(false);
  expect(calls).toEqual(["save"]);
});

it("offers a reload on conflict", async () => {
  const { calls, button } = mount({ saveState: "conflict" });
  await userEvent.click(button("Reload"));
  expect(calls).toEqual(["reload"]);
});

it("does nothing when there is nothing to undo or redo", async () => {
  const { calls, button } = mount({ canUndo: false, canRedo: false });
  expect(button("Undo").getAttribute("aria-disabled")).toBe("true");
  expect(button("Redo").getAttribute("aria-disabled")).toBe("true");
  button("Save").focus();
  await userEvent.keyboard("{Control>}z{/Control}");
  await userEvent.keyboard("{Control>}y{/Control}");
  expect(calls).toEqual([]);
});

it.each([[1280, true], [390, false]])("at %s px the table stands beside the view: %s", async (width, beside) => {
  await page.viewport(width, 800);
  const rendered = renderThemed(
    <StructureEditor label="Structure" scene={scene([atom(1)])} selectedIds={[]} onSelect={() => {}}
      rows={[{ id: 1, species: "Ar", raw: ["0", "0", "0"] }]} unit="sigma" readOnly={false} errors={{}} onEdit={() => {}}
      saveState="saved" canUndo={false} canRedo={false} onUndo={() => {}} onRedo={() => {}} onSave={() => {}} onReload={() => {}} />,
  );
  await expect.poll(() => rendered.container.querySelector("canvas")?.getBoundingClientRect().width ?? 0).toBeGreaterThan(300);
  const canvas = rendered.container.querySelector("canvas")!.getBoundingClientRect();
  const table = rendered.container.querySelector("table")!.getBoundingClientRect();
  expect(table.left >= canvas.right).toBe(beside);
  expect(table.top >= canvas.bottom).toBe(!beside);
});

it("fills a stack that shrinks its children, without widening a phone page", async () => {
  await page.viewport(390, 800);
  const rendered = renderThemed(
    <div className="ui-stack">
      <section className="ui-stack">
        <StructureEditor label="Structure" scene={scene([atom(1)])} selectedIds={[]} onSelect={() => {}}
          rows={[{ id: 1, species: "Ar", raw: ["0", "0", "0"] }]} unit="sigma" readOnly={false} errors={{}} onEdit={() => {}}
          saveState="saved" canUndo={false} canRedo={false} onUndo={() => {}} onRedo={() => {}} onSave={() => {}} onReload={() => {}} />
      </section>
    </div>,
  );
  const stack = rendered.container.firstElementChild!.getBoundingClientRect().width;
  await expect.poll(() => rendered.container.querySelector("canvas")?.getBoundingClientRect().width).toBeCloseTo(stack, 0);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});
