import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { GeometryTable } from "./GeometryTable.tsx";

const meta = {
  title: "DS-O01/GeometryTable",
  component: GeometryTable,
  args: {
    rows: [{ id: 1, species: "Ar", raw: ["0", "0", "0"] }, { id: 2, species: "Ar", raw: ["1.12", "0", "0"] }],
    unit: "sigma", readOnly: false, errors: {}, selectedIds: [1], onSelect: () => {}, onEdit: () => {},
  },
} satisfies Meta<typeof GeometryTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Editable: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("table")).toBeVisible();
  },
};
export const ReadOnly: Story = { args: { readOnly: true } };
export const WithError: Story = { args: { errors: { "2.x": "too close to atom 1" } } };
