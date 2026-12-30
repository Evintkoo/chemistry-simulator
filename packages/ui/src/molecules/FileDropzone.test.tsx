import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { FileDropzone } from "./FileDropzone.tsx";

afterEach(cleanup);

function setup(disabled = false) {
  const files: string[] = [];
  const rejects: string[] = [];
  const { container } = renderThemed(
    <FileDropzone accept={[".xyz"]} maxBytes={4} disabled={disabled} onFile={(f) => files.push(f.name)} onReject={(r) => rejects.push(r)} />,
  );
  const drop = (...list: File[]) => {
    const data = new DataTransfer();
    for (const file of list) data.items.add(file);
    container.firstElementChild!.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
  };
  return { container, files, rejects, drop };
}
const file = (name: string, size: number) => new File([new Uint8Array(size)], name);

test.each([
  [[file("a.xyz", 4)], ["a.xyz"], []],
  [[file("a.xyz", 5)], [], ["too_large"]],
  [[file("a.txt", 1)], [], ["wrong_type"]],
  [[file("a.xyz", 1), file("b.xyz", 1)], [], ["multiple"]],
])("dropped files", (dropped, accepted, rejected) => {
  const s = setup();
  s.drop(...dropped);
  expect([s.files, s.rejects]).toEqual([accepted, rejected]);
});

test("disabled calls nothing", () => {
  const s = setup(true);
  s.drop(file("a.xyz", 1));
  expect([s.files, s.rejects]).toEqual([[], []]);
});

test("Enter opens the picker", async () => {
  const s = setup();
  let opened = 0;
  s.container.querySelector("input")!.addEventListener("click", (e) => {
    opened += 1;
    e.preventDefault();
  });
  s.container.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toBe(1);
});

test("a chosen file is taken, and can be chosen again", async () => {
  const s = setup();
  const input = s.container.querySelector("input")!;
  await userEvent.upload(input, file("a.xyz", 1));
  await userEvent.upload(input, file("a.xyz", 1));
  expect(s.files).toEqual(["a.xyz", "a.xyz"]);
  expect(input.value).toBe("");
});

test("dragging over allows the drop", () => {
  const s = setup();
  const over = new DragEvent("dragover", { dataTransfer: new DataTransfer(), bubbles: true, cancelable: true });
  s.container.firstElementChild!.dispatchEvent(over);
  expect(over.defaultPrevented).toBe(true);
});
