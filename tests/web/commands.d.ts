// Gives `cdp()` its Playwright type.
import type {} from "@vitest/browser-playwright";
import type { RecordedRequest, Routes } from "./testServer.ts";

declare module "vitest/browser" {
  interface BrowserCommands {
    startServer(routes: Routes): Promise<{ id: number; url: string }>;
    serverRequests(id: number): Promise<RecordedRequest[]>;
    serverStreams(id: number): Promise<number>;
    stopServer(id: number): Promise<void>;
  }
}
