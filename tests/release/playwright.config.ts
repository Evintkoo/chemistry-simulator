// The specs of the shipped stack. Setting the two variables makes plan 06's helpers start no stack.
import { fileURLToPath } from "node:url";
import { stackConfig } from "../integration/helpers/playwright.ts";

process.env.BSTUDIO_BASE_URL = "http://localhost:8089";
process.env.BSTUDIO_COMPOSE_PROJECT = "bstudio-09ship";
process.env.BSTUDIO_PORT = "8089";

export default {
  ...stackConfig({ plan: 9, testDir: "." }),
  globalSetup: fileURLToPath(new URL("./compose.ts", import.meta.url)),
  grepInvert: process.env.BSTUDIO_RELEASE_SESSIONS === "1" ? /@dev-stack/ : /@dev-stack|@release/,
};
