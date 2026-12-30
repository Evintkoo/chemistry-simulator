import { afterEach, describe, expect, it } from "vitest";
import { type Reply, startTestServer, type TestServer } from "../../../../tests/web/testServer.ts";
import { atomsFrame, message } from "../testdata/liveFrame.ts";
import { createLiveReader, type LiveState, watchLive } from "./watchLive.ts";

let server: TestServer | undefined;
let watch: { close(): void } | undefined;
afterEach(async () => {
  watch?.close();
  await server?.close();
  server = undefined;
});

const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]));

async function start(replies: Reply[], options: { silenceMs?: number } = {}) {
  server = await startTestServer({ "GET /api/v1/attempts/a1/live": replies });
  const seen: number[] = [];
  const states: LiveState[] = [];
  watch = watchLive("a1", (f) => seen.push(f.header.seq), (s) => states.push(s), { baseUrl: server.url, retryMs: 10, ...options });
  return { seen, states };
}

describe("createLiveReader", () => {
  it("joins split chunks and keeps only the newest frame", () => {
    const read = createLiveReader();
    const bytes = join(message(null), message(atomsFrame(1)), message(atomsFrame(2)));
    expect(read(bytes.subarray(0, 6))).toEqual({ messages: 1, frame: null });
    const rest = read(bytes.subarray(6));
    expect(rest.messages).toBe(2);
    expect(rest.frame).toEqual(atomsFrame(2));
  });

  it("refuses an impossible length", () => {
    expect(() => createLiveReader()(Uint8Array.of(255, 255, 255, 255))).toThrow();
  });
});

describe("watchLive", () => {
  it("delivers each new frame once and ends with the stream", async () => {
    const { seen, states } = await start([{ status: 200, bytes: [...join(message(null), message(atomsFrame(7)))] }]);
    await expect.poll(() => states.at(-1)).toBe("ended");
    expect(seen).toEqual([7]);
    expect(states).toEqual(["connecting", "live", "ended"]);
  });

  it("retries a busy server and gives up on a refusal", async () => {
    const { states } = await start([{ status: 503 }, { status: 404 }]);
    await expect.poll(() => states.at(-1)).toBe("failed");
    expect(states).toEqual(["connecting", "reconnecting", "failed"]);
    expect(server!.requests).toHaveLength(2);
  });

  it("reconnects when the stream stays silent", async () => {
    const { states } = await start([{ status: 200, hang: true }, { status: 200, bytes: [...message(atomsFrame(1))] }], { silenceMs: 50 });
    await expect.poll(() => states.at(-1)).toBe("ended");
    expect(states).toEqual(["connecting", "reconnecting", "live", "ended"]);
  });
});
