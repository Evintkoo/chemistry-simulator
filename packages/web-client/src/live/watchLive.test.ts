import { afterEach, describe, expect, it } from "vitest";
import { type Reply, startTestServer, type TestServer } from "../../../../tests/web/testServer.ts";
import { atomsFrame, controlMessage, endMessage, message } from "../testdata/liveFrame.ts";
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
  const controls: unknown[] = [];
  watch = watchLive("a1", (f) => seen.push(f.header.seq), (s) => states.push(s),
    { baseUrl: server.url, retryMs: 10, onControl: (c) => controls.push(c), ...options });
  return { seen, states, controls };
}

describe("createLiveReader", () => {
  it("joins split chunks and keeps only the newest frame", () => {
    const read = createLiveReader();
    const bytes = join(message(null), message(atomsFrame(1)), message(atomsFrame(2)));
    expect(read(bytes.subarray(0, 6))).toEqual({ messages: 1, frame: null, controls: [], ended: false });
    const rest = read(bytes.subarray(6));
    expect(rest.messages).toBe(2);
    expect(rest.frame).toEqual(atomsFrame(2));
  });

  it("reads the control state and the end of the run apart from the frames", () => {
    const held = { live: true, paused: true, stepsPerSecond: 600 };
    const got = createLiveReader()(join(controlMessage(held), message(atomsFrame(1)), endMessage()));
    expect(got).toEqual({ messages: 3, frame: atomsFrame(1), controls: [held], ended: true });
  });

  it("refuses an impossible length", () => {
    expect(() => createLiveReader()(Uint8Array.of(254, 255, 255, 255))).toThrow();
  });
});

describe("watchLive", () => {
  it("delivers each new frame once and ends at the end message", async () => {
    const { seen, states } = await start([{ status: 200, bytes: [...join(message(null), message(atomsFrame(7)), endMessage())] }]);
    await expect.poll(() => states.at(-1)).toBe("ended");
    expect(seen).toEqual([7]);
    expect(states).toEqual(["connecting", "live", "ended"]);
  });

  it("treats a stream closed without the end message as lost, and does not deliver a frame twice", async () => {
    const running = { live: true, paused: false, stepsPerSecond: 600 };
    const resumed = { live: true, paused: false, stepsPerSecond: 0 };
    const { seen, states, controls } = await start([
      { status: 200, bytes: [...join(controlMessage(running), message(atomsFrame(1)))] },
      { status: 200, bytes: [...join(controlMessage(resumed), message(atomsFrame(1)), message(atomsFrame(2)), endMessage())] },
    ]);
    await expect.poll(() => states.at(-1)).toBe("ended");
    expect(states).toContain("reconnecting");
    expect(seen).toEqual([1, 2]);
    expect(controls).toEqual([running, resumed]);
  });

  it("retries a busy server and gives up on a refusal", async () => {
    const { states } = await start([{ status: 503 }, { status: 404 }]);
    await expect.poll(() => states.at(-1)).toBe("failed");
    expect(states).toEqual(["connecting", "reconnecting", "failed"]);
    expect(server!.requests).toHaveLength(2);
  });

  it("reconnects when the stream stays silent", async () => {
    const { states } = await start([{ status: 200, hang: true }, { status: 200, bytes: [...join(message(atomsFrame(1)), endMessage())] }], { silenceMs: 50 });
    await expect.poll(() => states.at(-1)).toBe("ended");
    expect(states).toEqual(["connecting", "reconnecting", "live", "ended"]);
  });
});

describe("watchLive, the unusual stream", () => {
  it("waits for the rest of a message that is cut", () => {
    const read = createLiveReader();
    const bytes = message(atomsFrame(1));
    expect(read(bytes.subarray(0, 10))).toEqual({ messages: 0, frame: null, controls: [], ended: false });
    expect(read(bytes.subarray(10)).messages).toBe(1);
  });

  it("delivers a frame once and keeps saying live when a later one cannot be read", async () => {
    const bad = atomsFrame(2).slice();
    bad[0] = 0;
    const bytes = join(message(atomsFrame(1)), message(atomsFrame(1)));
    const { seen, states } = await start([
      { status: 200, bytes: [...bytes.subarray(0, 10)] },
      { status: 200, bytes: [...bytes] },
      { status: 200, bytes: [...join(message(atomsFrame(1)), message(bad))] },
      { status: 200, bytes: [...join(message(bad), endMessage())] },
    ]);
    await expect.poll(() => states.at(-1)).toBe("ended");
    expect(seen).toEqual([1]);
  });

  it("says nothing more once closed", async () => {
    const { states } = await start([{ status: 200, hang: true }]);
    await expect.poll(() => server!.requests.length).toBe(1);
    watch!.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(states).toEqual(["connecting"]);
  });
});

/** A real response whose body this test feeds, one message at a time. */
const feeding = (chunks: readonly Uint8Array[], before: (at: number) => void = () => {}): typeof fetch => async () => {
  let at = 0;
  return new Response(new ReadableStream<Uint8Array>({
    pull(controller) {
      before(at);
      const next = chunks[at++];
      if (next) controller.enqueue(next.slice());
      else controller.close();
    },
  }, { highWaterMark: 0 }));
};

describe("watchLive, one message at a time", () => {
  it("delivers a repeated frame once and stays live over one it cannot read", async () => {
    const bad = atomsFrame(2).slice();
    bad[0] = 0;
    const seen: number[] = [];
    const states: LiveState[] = [];
    watch = watchLive("a1", (f) => seen.push(f.header.seq), (s) => states.push(s),
      { fetchImpl: feeding([message(atomsFrame(1)), message(atomsFrame(1)), message(bad), endMessage()]) });
    await expect.poll(() => states.at(-1)).toBe("ended");
    expect(seen).toEqual([1]);
    expect(states).toEqual(["connecting", "live", "ended"]);
  });

  it("takes nothing that arrives after it was closed", async () => {
    const seen: number[] = [];
    let closed = false;
    watch = watchLive("a1", (f) => seen.push(f.header.seq), () => {},
      { fetchImpl: feeding([message(atomsFrame(1))], () => { watch!.close(); closed = true; }) });
    await expect.poll(() => closed).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen).toEqual([]);
  });
});
