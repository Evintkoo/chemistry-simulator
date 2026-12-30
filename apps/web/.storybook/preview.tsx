import type { Preview } from "@storybook/react-vite";
import "../../../packages/design-tokens/theme.css";

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
const widths = [360, 768, 1024, 1440];

const preview: Preview = {
  parameters: {
    a11y: { test: "error" },
    viewport: {
      options: Object.fromEntries(
        widths.map((w) => [`w${w}`, { name: `${w}`, styles: { width: `${w}px`, height: "900px" } }]),
      ),
    },
  },
  globalTypes: {
    theme: { toolbar: { title: "Theme", items: ["light", "dark"] } },
    edition: { toolbar: { title: "Edition", items: ["materials", "quantum"] } },
  },
  initialGlobals: { theme: env?.STORYBOOK_THEME ?? "light", edition: "materials" },
  decorators: [
    (Story, context) => {
      document.documentElement.dataset.theme = String(context.globals.theme);
      document.documentElement.dataset.edition = String(context.globals.edition);
      return <Story />;
    },
  ],
};

export default preview;
