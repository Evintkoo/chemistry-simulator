import { fileURLToPath } from "node:url";
import base, { CSP } from "../../../apps/web/vite.config.ts";

export default {
  ...base,
  root: fileURLToPath(new URL(".", import.meta.url)),
  build: { ...base.build, outDir: "dist", emptyOutDir: true },
  preview: { port: 4185, strictPort: true, headers: { "Content-Security-Policy": CSP } },
};
