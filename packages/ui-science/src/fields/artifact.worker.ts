import { createArtifactHandler } from "./artifactHandler.ts";

self.onmessage = createArtifactHandler((m, transfer) => self.postMessage(m, { transfer: transfer ?? [] }), (url, init) => fetch(url, init));
