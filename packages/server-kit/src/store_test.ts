/// <reference lib="deno.ns" />
import assert from "node:assert/strict";
import { makeWorld, type World } from "../../../tests/backend/helpers/world.ts";
import { BLOCK_BYTES, lockStoreShared, objectPath, openVerified, type Placed, placeFile } from "./store.ts";

const stream = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();

async function place(world: World, bytes: Uint8Array, expect?: { sha256: string; bytes: number }) {
  return await world.sql.begin(async (tx) => {
    await lockStoreShared(tx);
    return await placeFile(tx, world.dataDir, stream(bytes), expect);
  }) as Awaited<ReturnType<typeof placeFile>>;
}

async function read(world: World, p: Placed, start: number, length: number) {
  const got = await openVerified(world.dataDir, p.sha256, p.blocks, start, length);
  return got.ok ? new Uint8Array(await new Response(got.value).arrayBuffer()) : got.error.code;
}

Deno.test("content store: digests, ranges, damage and repair", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const bytes = new Uint8Array(3 * BLOCK_BYTES + 10);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    const placed = await place(world, bytes);
    assert.ok(placed.ok);
    assert.equal(placed.value.blocks.length, 4);
    assert.equal(placed.value.bytes, bytes.length);
    for (const [start, length] of [[0, 10], [BLOCK_BYTES - 5, 10], [BLOCK_BYTES, 2 * BLOCK_BYTES + 10], [bytes.length, 0]]) {
      assert.deepEqual(await read(world, placed.value, start, length), bytes.subarray(start, start + length));
    }

    const wrong = await place(world, new Uint8Array([1]), { sha256: "0".repeat(64), bytes: 1 });
    assert.ok(!wrong.ok);
    assert.deepEqual(Array.from(Deno.readDirSync(`${world.dataDir}/tmp`)), []);
    assert.equal(Array.from(Deno.readDirSync(`${world.dataDir}/objects`)).length, 1);

    // A byte of block 2 (index 1) flipped: a read over blocks 1 and 2 gives no byte.
    const path = objectPath(world.dataDir, placed.value.sha256);
    const damaged = bytes.slice();
    damaged[BLOCK_BYTES + 3] ^= 1;
    await Deno.writeFile(path, damaged);
    assert.equal(await read(world, placed.value, 0, 2 * BLOCK_BYTES), "integrity");
    assert.deepEqual(await read(world, placed.value, 0, 10), bytes.subarray(0, 10));
    await Deno.remove(path);
    assert.equal(await read(world, placed.value, 0, 10), "integrity");

    const run = await world.seedResult([{ name: "a.bin", bytes }]);
    await world.sql`update app.artifacts set corrupt_at = clock_timestamp() where id = ${run.artifacts["a.bin"]}`;
    await place(world, bytes);
    const [{ corrupt_at }] = await world.sql`select corrupt_at from app.artifacts`;
    assert.equal(corrupt_at, null);

    // Two transactions placing the same two contents in opposite order both commit.
    const a = new Uint8Array([10]);
    const b = new Uint8Array([11]);
    const both = (first: Uint8Array, second: Uint8Array) =>
      world.sql.begin(async (tx) => {
        await lockStoreShared(tx);
        await placeFile(tx, world.dataDir, stream(first));
        await placeFile(tx, world.dataDir, stream(second));
      });
    await Promise.all([both(a, b), both(b, a)]);
  } finally {
    await world.close();
  }
});

Deno.test("content that does not match, files that change or cannot be opened, a reader that stops", async () => {
  const world = await makeWorld(import.meta.url);
  try {
    const bytes = new Uint8Array(2 * BLOCK_BYTES).fill(7);
    const wrong = await place(world, bytes, { sha256: "0".repeat(64), bytes: bytes.length });
    assert.ok(!wrong.ok);
    assert.equal(wrong.error.code, "integrity");
    const placed = await place(world, bytes);
    assert.ok(placed.ok);
    const { sha256, blocks } = placed.value;
    const open = async (start: number, length: number) => {
      const got = await openVerified(world.dataDir, sha256, blocks, start, length);
      assert.ok(got.ok);
      return got.value.getReader();
    };
    // Fewer digests than the file has blocks.
    const short = await openVerified(world.dataDir, sha256, blocks.slice(0, 1), 0, bytes.length);
    assert.ok(!short.ok);

    const stopped = await open(0, bytes.length);
    await stopped.read();
    await stopped.cancel();

    const changing = await open(0, bytes.length);
    await changing.read();
    await Deno.truncate(objectPath(world.dataDir, sha256), BLOCK_BYTES);
    await assert.rejects(changing.read(), /changed while being read/);

    // A path that cannot be opened is not the same as a file that is missing.
    await Deno.remove(objectPath(world.dataDir, sha256));
    await Deno.symlink(objectPath(world.dataDir, sha256), objectPath(world.dataDir, sha256));
    await assert.rejects(openVerified(world.dataDir, sha256, blocks, 0, 1));
  } finally {
    await world.close();
  }
});
