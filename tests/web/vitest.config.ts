import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { serverCommands } from "./serverCommands.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const storybookDir = `${root}apps/web/.storybook`;

// The Storybook addon is a dependency of the app package, not of the root.
const appRequire = createRequire(`${root}apps/web/package.json`);
const { storybookTest } = (await import(
  pathToFileURL(appRequire.resolve("@storybook/addon-vitest/vitest-plugin")).href
)) as { storybookTest(o: { configDir: string }): never };

const WEB = "packages/{design-tokens,ui,ui-science,web-client}";

const browser = () => ({
  enabled: true,
  headless: true,
  provider: playwright({ contextOptions: { permissions: ["clipboard-read", "clipboard-write"] } }),
  instances: [{ browser: "chromium" as const }],
  commands: serverCommands,
});

const storybook = (theme: "light" | "dark") => ({
  extends: true as const,
  plugins: [storybookTest({ configDir: storybookDir })],
  define: { "import.meta.env.STORYBOOK_THEME": JSON.stringify(theme) },
  test: { name: `storybook-${theme}`, browser: browser() },
});

export default defineConfig({
  root,
  define: { __APP_VERSION__: JSON.stringify("test") },
  test: {
    // Each browser page renders WebGL in software; one per core starves them and tests time out.
    maxWorkers: 3,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: [`${WEB}/**/*.test.ts`, "apps/web/src/**/*.test.ts", "apps/web/.storybook/*.test.ts", "tests/web/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          include: [`${WEB}/**/*.test.tsx`, "apps/web/src/**/*.test.tsx", "apps/web/.storybook/*.test.tsx"],
          browser: browser(),
        },
      },
      storybook("light"),
      storybook("dark"),
    ],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**", "apps/web/src/**", "apps/web/.storybook/**"],
      exclude: [
        "packages/{contracts,domain-core,server-kit,blood-core,materials-engine,quantum-engine}/**",
        "**/*.test.{ts,tsx}",
        "**/*.stories.tsx",
        "**/testdata/**",
        "**/*.config.ts",
        "**/*.css",
      ],
    },
  },
});
