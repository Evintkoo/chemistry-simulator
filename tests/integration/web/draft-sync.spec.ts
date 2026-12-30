// W06-04: autosave against the real server, in Node with real timers.
import { expect, test } from "@playwright/test";
import { api, newProject, unwrap } from "../helpers/api.ts";
import { createDraftSync, loadDraft, type SyncState } from "../../../apps/web/src/features/drafts/model/draftSync.ts";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function open(projectId: string) {
  const states: SyncState[] = [];
  const sync = createDraftSync({
    api: api(), projectId, target: new EventTarget(),
    timers: { set: (fn, ms) => setTimeout(fn, ms) as unknown as number, clear: (id) => clearTimeout(id) },
    onState: (s) => states.push(s),
  });
  return { sync, status: () => states.at(-1)?.status };
}

test("W06-04 autosave against the server", async () => {
  const { id } = await newProject("materials", "W06-04");
  const draft = () => unwrap(api().getDraft(id));
  const first = open(id);
  const second = open(id);
  await sleep(500); // both have loaded version 0
  first.sync.edit("structure", { a: 1 });
  await sleep(1900);
  expect((await draft()).rowVersion).toBe(0);
  await sleep(700);
  expect((await draft()).structure).toEqual({ a: 1 });

  second.sync.edit("structure", { a: 2 });
  await sleep(2600);
  expect(second.status()).toBe("conflict");
  expect((await draft()).structure).toEqual({ a: 1 });
  second.sync.keepMine();
  await sleep(500);
  expect(second.status()).toBe("saved");
  expect((await draft()).structure).toEqual({ a: 2 });

  // An unsaved section based on an older revision is offered after a reload, not applied.
  second.sync.edit("structure", { baseRevisionId: "old", value: { a: 3 } });
  second.sync.flush();
  await sleep(500);
  const offered = loadDraft(await draft(), { structure: null, recipe: null });
  expect(offered.offer.structure).toEqual({ a: 3 });
  expect(offered.apply.structure).toBeUndefined();
  first.sync.close();
  second.sync.close();
});
