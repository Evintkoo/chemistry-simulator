import { createRequire } from "node:module";
import type { StorybookConfig } from "@storybook/react-vite";

const require = createRequire(import.meta.url);

const config: StorybookConfig = {
  framework: "@storybook/react-vite",
  stories: [
    "../../../packages/{ui,ui-science}/src/**/*.stories.tsx",
    "../src/editions/*/ui/**/*.stories.tsx",
    "../src/routes/**/*.stories.tsx",
  ],
  addons: ["@storybook/addon-a11y", "@storybook/addon-vitest"],
  // Stories live in packages that do not depend on Storybook, so resolve it from the app.
  viteFinal: (vite) => ({
    ...vite,
    resolve: {
      ...vite.resolve,
      alias: [
        ...(Array.isArray(vite.resolve?.alias) ? vite.resolve.alias : []),
        { find: /^storybook\/test$/, replacement: require.resolve("storybook/test") },
      ],
    },
  }),
};

export default config;
