import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import base, { CSP } from "../../../apps/web/vite.config.ts";

// The harness sits outside every package, so it borrows the app's dependencies.
const app = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
const packageDir = (name: string) => dirname(app.resolve(`${name}/package.json`));
const source = (name: string) => fileURLToPath(new URL(`../../../packages/${name}/src/index.ts`, import.meta.url));

export default {
  ...base,
  root: fileURLToPath(new URL(".", import.meta.url)),
  resolve: {
    alias: {
      react: packageDir("react"),
      "react-dom": packageDir("react-dom"),
      "@bstudio/ui-science": source("ui-science"),
      "@bstudio/ui": source("ui"),
    },
  },
  build: { ...base.build, outDir: "dist", emptyOutDir: true },
  preview: { port: 4185, strictPort: true, headers: { "Content-Security-Policy": CSP } },
};
