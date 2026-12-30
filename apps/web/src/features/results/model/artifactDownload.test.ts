import { afterEach, expect, it } from "vitest";
import type { ArtifactInfo } from "@bstudio/contracts";
import { startTestServer, type TestServer } from "../../../../../../tests/web/testServer.ts";
import { artifactWindows, fetchArtifact } from "./artifactDownload.ts";

let server: TestServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

const artifact = (over: Partial<ArtifactInfo>): ArtifactInfo => ({
  id: "i", attemptId: "a", name: "positions.bsar", kind: "trajectory", sha256: "", bytes: 0, dtype: "f64", shape: [3, 4],
  units: null, validity: "accepted", ...over,
});

it("asks for one window when everything fits in a request, else for several", () => {
  expect(artifactWindows(artifact({}))).toEqual([{ offset: 0, count: 3 }]);
  // 32 bytes to a row: 262144 rows fill 8 MiB.
  expect(artifactWindows(artifact({ shape: [300_000, 4] })))
    .toEqual([{ offset: 0, count: 262_144 }, { offset: 262_144, count: 37_856 }]);
  expect(artifactWindows(artifact({ dtype: null, shape: null, bytes: 8_388_609 })))
    .toEqual([{ offset: 0, count: 8_388_608 }, { offset: 8_388_608, count: 1 }]);
});

it("joins the windows in order, and reports a refused one", async () => {
  server = await startTestServer({ "GET /data": [
    { status: 200, bytes: [1, 2] }, { status: 200, bytes: [3] }, { status: 503, json: {} },
  ] });
  const windows = [{ offset: 0, count: 2 }, { offset: 2, count: 1 }];
  const url = (w: { offset: number }) => `${server!.url}/data?offset=${w.offset}`;
  const got = await fetchArtifact(windows, url);
  expect(got.ok && [...new Uint8Array(await got.value.arrayBuffer())]).toEqual([1, 2, 3]);
  expect((await fetchArtifact(windows, url)).ok).toBe(false);
});
