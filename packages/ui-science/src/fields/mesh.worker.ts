import { createMeshHandler } from "./meshHandler.ts";

self.onmessage = createMeshHandler((m, transfer) => self.postMessage(m, { transfer: transfer ?? [] }));
