import assert from "node:assert/strict";
import {
  controlText,
  liveControlPath,
  liveFramePath,
  liveFrameSeq,
  parseControl,
  removeLive,
  replaceFile,
  writeLiveControl,
} from "./live.ts";

/** A BSLV frame written by hand from L2, apart from the production reader. */
function frame(header: unknown, floats: number, edit: (bytes: Uint8Array) => void = () => {}): Uint8Array {
  let json = JSON.stringify(header);
  while ((12 + json.length) % 8 !== 0) json += " ";
  const bytes = new Uint8Array(12 + json.length + 4 * floats);
  bytes.set(new TextEncoder().encode("BSLV"));
  const view = new DataView(bytes.buffer);
  view.setUint32(4, 1, true);
  view.setUint32(8, json.length, true);
  bytes.set(new TextEncoder().encode(json), 12);
  edit(bytes);
  return bytes;
}

const header = { seq: 7, kind: "atoms", step: 3, arrays: [{ name: "positions", shape: [2, 3] }, { name: "scalar", shape: [2] }] };

Deno.test("a whole frame has its seq; each defect refuses it", () => {
  assert.equal(liveFrameSeq(frame(header, 8)), 7);
  assert.equal(liveFrameSeq(frame({ ...header, kind: "density" }, 8)), 7);
  const table: [string, Uint8Array][] = [
    ["short", frame(header, 8).subarray(0, 11)],
    ["magic", frame(header, 8, (b) => b[0] = 0x41)],
    ["version", frame(header, 8, (b) => b[4] = 2)],
    ["header length past the end", frame(header, 8, (b) => b[9] = 0xff)],
    ["one float too few", frame(header, 7)],
    ["one float too many", frame(header, 9)],
    ["no seq", frame({ ...header, seq: undefined }, 8)],
    ["kind", frame({ ...header, kind: "other" }, 8)],
    ["arrays not a list", frame({ ...header, arrays: 8 }, 8)],
    ["negative shape", frame({ ...header, arrays: [{ name: "positions", shape: [-2, -4] }] }, 8)],
    ["not json", frame(header, 8, (b) => b[12] = 0x78)],
    ["over 2 MiB", frame({ ...header, arrays: [{ name: "density", shape: [524288] }] }, 524288)],
  ];
  for (const [name, bytes] of table) assert.equal(liveFrameSeq(bytes), null, name);
});

Deno.test("the control file has the worker's form and reads back", () => {
  const control = { paused: true, stepsPerSecond: 600 };
  assert.equal(controlText(control), '{"v":1,"paused":true,"steps_per_second":600}');
  assert.deepEqual(parseControl(controlText(control)), control);
  for (const bad of ["", "x", "null", '{"v":2,"paused":true,"steps_per_second":1}', '{"v":1,"paused":1,"steps_per_second":1}']) {
    assert.equal(parseControl(bad), null, bad);
  }
});

Deno.test("control files are replaced whole and removed with the frame", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await writeLiveControl(dir, "a", { paused: false, stepsPerSecond: 30 });
    await writeLiveControl(dir, "a", { paused: true, stepsPerSecond: 0 });
    assert.deepEqual(parseControl(await Deno.readTextFile(liveControlPath(dir, "a"))), { paused: true, stepsPerSecond: 0 });
    assert.equal((await Deno.stat(liveControlPath(dir, "a"))).mode! & 0o777, 0o640);
    await Deno.writeTextFile(liveFramePath(dir, "a"), "frame");
    await removeLive(dir, "a");
    await removeLive(dir, "a");
    assert.deepEqual([...Deno.readDirSync(`${dir}/live`)], []);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("a replace that fails leaves no temporary file, and a remove that fails says so", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.mkdir(`${dir}/target`);
    await assert.rejects(replaceFile(`${dir}/target`, "text", 0o640));
    assert.deepEqual([...Deno.readDirSync(dir)].map((e) => e.name), ["target"]);
    await Deno.mkdir(`${liveFramePath(dir, "a")}/inside`, { recursive: true });
    await assert.rejects(removeLive(dir, "a"), (e) => !(e instanceof Deno.errors.NotFound));
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
