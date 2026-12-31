import type { Meta, StoryObj } from "@storybook/react-vite";
import { StageLayout } from "./StageLayout.tsx";

const meta = {
  title: "DS-T01/StageLayout",
  component: StageLayout,
  args: { label: "Stage", stage: <div />, overlay: { topLeft: <span>Step 120</span> }, panel: <p>Panel</p>, transport: <div className="ui-transport">Transport</div> },
} satisfies Meta<typeof StageLayout>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const WithResultAndCharts: Story = { args: { summary: <p>Result</p>, below: <p>Charts</p>, panelLabel: "Setup" } };
