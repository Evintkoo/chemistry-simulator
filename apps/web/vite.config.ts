import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { chunkModules } from "./src/build/chunkModules.ts";

// Sent by the Deno API in production (plan 04) and by every preview server here.
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; img-src 'self'; font-src 'self'; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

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
