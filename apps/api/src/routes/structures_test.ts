import assert from "node:assert/strict";
import { objectPath } from "@bstudio/server-kit";
import { startApi } from "../../../../tests/backend/helpers/api.ts";
import { makeWorld } from "../../../../tests/backend/helpers/world.ts";
import { structures } from "./structures.ts";

const XYZ = "2\ntwo atoms\nA 1 1 1\nA 3 1 1\n";
const OPTIONS = { format: "xyz", units: "lj_reduced", cell: [10, 10, 10] };

Deno.test("import, store, inline and read back structures", async () => {
  const world = await makeWorld(import.meta.url);
  const api = startApi(world, [structures]);
  const project = async (edition: string) =>
    (await world.sql<{ id: string }[]>`insert into app.projects (edition, name) values (${edition}, 's') returning id`)[0].id;
  const upload = async (pid: string, text: string | Uint8Array, options: unknown = OPTIONS) => {
    const form = new FormData();
    form.set("file", new File([text as Uint8Array<ArrayBuffer>], "in.xyz"));
    form.set("options", JSON.stringify(options));
    const response = await api.request(`/api/v1/projects/${pid}/imports`, { method: "POST", body: form });
    return { status: response.status, body: await response.json() };
  };
  const create = async (pid: string, json: unknown) => {
    const response = await api.request(`/api/v1/projects/${pid}/structures`, { method: "POST", json });
    return { status: response.status, body: await response.json() };
  };
  const revisions = async () =>
    (await world.sql<{ n: number }[]>`select count(*)::int as n from app.structure_revisions`)[0].n;
  try {
    const pid = await project("materials");
    const preview = await upload(pid, XYZ);
    assert.equal(preview.status, 200);
    assert.equal(preview.body.atomCount, 2);

    const made = await create(pid, { source: "import", importId: preview.body.importId, options: OPTIONS, parentId: null });
    assert.equal(made.status, 201);
    assert.equal(made.body.atomCount, 2);
    assert.equal(made.body.units, "lj_reduced");
    const stored = await Deno.readTextFile(objectPath(world.dataDir, preview.body.originalSha256));
    assert.equal(stored, XYZ);
    const read = await (await api.request(`/api/v1/structures/${made.body.id}`)).json();
    assert.deepEqual(read, made.body);

    const inline = await create(pid, { source: "inline", structure: made.body.structure, parentId: made.body.id });
    assert.equal(inline.status, 201);
    assert.equal(inline.body.parentId, made.body.id);

    const before = await revisions();
    const overlapping = structuredClone(made.body.structure);
    overlapping.atoms.positions[1] = overlapping.atoms.positions[0];
    assert.equal((await create(pid, { source: "inline", structure: overlapping, parentId: null })).status, 422);
    const other = await project("materials");
    assert.equal((await create(other, { source: "inline", structure: made.body.structure, parentId: made.body.id })).status, 404);
    assert.equal(
      (await create(other, { source: "import", importId: preview.body.importId, options: OPTIONS, parentId: null })).status,
      404,
    );
    const short = await upload(pid, "3\nc\nA 1 1 1\nA 3 1 1\n");
    assert.equal(short.status, 422);
    assert.equal(await revisions(), before);

    // A molecule file does not belong in a materials project.
    const molecule = { format: "molecule_xyz", units: "bohr", charge: 0, multiplicity: 1 };
    assert.equal((await upload(pid, "2\nh2\nH 0 0 0\nH 0 0 1.4\n", molecule)).status, 400);

    // 64 MiB is read; one byte more is refused.
    const big = await upload(pid, new Uint8Array(64 * 1024 * 1024 + 1));
    assert.equal(big.status, 413);
    const limit = await upload(pid, new Uint8Array(64 * 1024 * 1024));
    assert.notEqual(limit.status, 413);
  } finally {
    await api.stop();
    await world.close();
  }
});
