import type { Meta, StoryObj } from "@storybook/react-vite";
import { MaterialsStudyView } from "./MaterialsStudyView.tsx";

const meta = {
  title: "DS-DM08/MaterialsStudyView",
  component: MaterialsStudyView,
  args: {
    notice: null, children: <p>Matrix</p>,
    panel: { title: "Sweep", excluded: 0, filter: "all", canRetry: true, onFilter: () => {}, onRetry: () => {},
      points: [{ index: 0, label: "T=1, density=0.8, seed=1", state: "failed", validity: null, href: "/materials/runs/a" }] },
  },
} satisfies Meta<typeof MaterialsStudyView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
