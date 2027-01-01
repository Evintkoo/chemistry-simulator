import { afterEach, expect, it } from "vitest";
import { createApi, createClientLog } from "@bstudio/web-client";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { useServerDraft, type ServerDraft } from "./useServerDraft.ts";

afterEach(cleanup);

const api = createApi({
  baseUrl: "http://127.0.0.1:1", fetchImpl: (i, o) => fetch(i, o), log: createClientLog({ level: "info", now: () => 0 }),
  onServerVersion: () => {}, sleep: async () => {},
});
let draft: ServerDraft;
function Probe() {
  draft = useServerDraft(api, "p");
  return null;
}
const leaving = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

it("binds the sync to the component and closes it on unmount", async () => {
  const view = render(<Probe />);
  await expect.poll(() => draft !== undefined).toBe(true);
  draft.edit("structure", { a: 1 });
  await expect.poll(() => draft.state.status).toBe("unsaved");
  expect(leaving()).toBe(true);
  view.unmount();
  expect(leaving()).toBe(false);
});

it("has nothing to wait for once it is gone", async () => {
  const view = render(<Probe />);
  const { settled } = draft;
  view.unmount();
  await expect(settled()).resolves.toBe("saved");
});
