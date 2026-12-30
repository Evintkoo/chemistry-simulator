import type { Meta, StoryObj } from "@storybook/react-vite";
import { attemptRunning, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { viewOf } from "../model/fieldPage.ts";
import { density } from "../testdata/field.ts";
import { FieldRunView, type FieldRunViewProps } from "./FieldRunView.tsx";

const args: FieldRunViewProps = {
  error: null, form: null, blocked: null, field: { state: "ready", value: { attempt: { ...attemptSucceeded, validity: "accepted" }, data: density } },
  view: viewOf({}, density), surfaces: { kind: "ready", surfaces: [] }, theme: "light",
  onIso: () => {}, onAxis: () => {}, onSlice: () => {}, onFigure: () => {}, onReload: () => {},
};
const meta = { title: "DS-DQ08/FieldRunView", component: FieldRunView, args } satisfies Meta<typeof FieldRunView>;

export default meta;

export const Loaded: StoryObj<typeof meta> = {};
export const Running: StoryObj<typeof meta> = { args: { field: { state: "ready", value: { attempt: attemptRunning, data: null } }, view: null } };
export const Blocked: StoryObj<typeof meta> = { args: { field: null, view: null, blocked: "Fields need a converged, accepted SCF run" } };
