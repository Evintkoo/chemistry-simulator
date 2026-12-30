import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { CSP } from "./csp.ts";
import { chunkModules } from "./src/build/chunkModules.ts";

export default defineConfig({
  plugins: [react(), tailwindcss(), chunkModules()],
  define: {
    __APP_VERSION__: JSON.stringify(process.env.APP_VERSION ?? "dev"),
    __APP_COMMIT__: JSON.stringify(process.env.APP_COMMIT ?? "dev"),
  },
  build: { manifest: true, assetsInlineLimit: 0, sourcemap: false },
  worker: { format: "es" },
  preview: { port: 8085, strictPort: true, headers: { "Content-Security-Policy": CSP } },
});
