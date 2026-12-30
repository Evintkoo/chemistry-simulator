// The unit tests of the helpers: a live stack and a real Chromium. Named *.spec.ts so Deno skips them.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = new URL("../../", import.meta.url);
const base = JSON.parse(readFileSync(new URL("tsconfig.base.json", root), "utf-8")) as {
  compilerOptions: { paths: Record<string, string[]> };
};
// Exact matches only: "@bstudio/domain-core" must not swallow "@bstudio/domain-core/structure".
const alias = Object.entries(base.compilerOptions.paths).map(([name, [target]]) => ({
  find: new RegExp(`^${name.replace(/[.]/g, "\\.")}$`),
  replacement: fileURLToPath(new URL(target, root)),
}));

export default defineConfig({
  root: fileURLToPath(root),
  resolve: { alias },
  test: {
    include: ["tests/integration/unit/*.spec.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 900_000,
    coverage: {
      provider: "v8",
      include: ["tests/integration/helpers/*.ts"],
      reporter: ["lcov", "text"],
      reportsDirectory: process.env.BSTUDIO_COVERAGE_DIR
        ? `${process.env.BSTUDIO_COVERAGE_DIR}/integration-ts`
        : ".dev/coverage-integration-ts",
    },
  },
});
