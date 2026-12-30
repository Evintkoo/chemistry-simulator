import type { Meta, StoryObj } from "@storybook/react-vite";
import { SettingsPanel } from "./SettingsPanel.tsx";

const meta = {
  title: "DS-O02/SettingsPanel",
  component: SettingsPanel,
  args: { preferences: "Theme follows the system", storage: "1.2 GiB used", retention: "Deleted projects are kept for 30 days", diagnostics: "No runs selected" },
} satisfies Meta<typeof SettingsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
