import type { Meta, StoryObj } from "@storybook/react-vite";
import { FormField } from "./FormField.tsx";

const meta = {
  title: "DS-M01/FormField",
  component: FormField,
  args: { id: "seed", label: "Seed", help: "Any integer", children: (a) => <input id={a.id} aria-describedby={a.describedBy || undefined} aria-invalid={a.invalid || undefined} defaultValue="42" /> },
} satisfies Meta<typeof FormField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Invalid: Story = { args: { error: "Required" } };
export const Narrow: Story = { globals: { viewport: { value: "w360" } } };
export const Wide: Story = { globals: { viewport: { value: "w1440" } } };
