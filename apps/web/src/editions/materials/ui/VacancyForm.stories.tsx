import type { Meta, StoryObj } from "@storybook/react-vite";
import { VacancyForm } from "./VacancyForm.tsx";

const meta = {
  title: "DS-DM07/VacancyForm",
  component: VacancyForm,
  args: { atomId: "1", error: null, blocked: null, busy: false, onAtomId: () => {}, onSubmit: () => {} },
} satisfies Meta<typeof VacancyForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const UnknownAtom: Story = { args: { atomId: "999", error: "there is no atom 999", blocked: "there is no atom 999" } };
