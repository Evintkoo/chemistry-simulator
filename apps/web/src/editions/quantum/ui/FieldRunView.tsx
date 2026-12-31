// The fields tab: ask for a field of a converged run, then look at it. Changing the view never submits a job.
import { useState } from "react";
import type { Issue, ValidityState } from "@bstudio/contracts";
import {
  Button, DomainInspector, ErrorText, Heading, Input, Label, Link, NumericInput, Radio, Spinner, STATE_WORDS, Text, ValidityBadge,
  formatNumber, useNumberFormat,
} from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import type { Gate } from "../../../app/editionKit.ts";
import { RouteError } from "../../../app/errors.tsx";
import { interpretation, limits, uncovered } from "../content.ts";
import { atomsOf, type FieldData, type FieldOptions, type FieldResult, type FieldViewState, type OrbitalRow } from "../model/fieldPage.ts";
import { defaultGrid, gridFromRaw, gridToRaw, type FieldQuantity, type GridRaw } from "../model/fieldRecipe.ts";
import type { Vec3 } from "../model/elements.ts";
import type { SurfaceState } from "../model/meshes.ts";
import type { ViewState } from "../model/result.ts";
import type { Axis } from "../model/slices.ts";
import { unitText } from "../../../app/units.ts";
import { ElectronicFieldViewport, type ElectronicFieldViewportProps } from "./ElectronicFieldViewport.tsx";
import { IsovalueField } from "./IsovalueField.tsx";
import { OrbitalSelector } from "./OrbitalSelector.tsx";

export type FieldFormProps = {
  readonly nuclei: readonly Vec3[];
  readonly orbitals: readonly OrbitalRow[];
  readonly orbital: number | undefined;
  readonly gate: Gate;
  readonly busy: boolean;
  readonly error: ApiError | null;
  onSubmit(options: FieldOptions): void;
  onReload(): void;
};

function FieldForm(p: FieldFormProps) {
  const [quantity, setQuantity] = useState<FieldQuantity>("density");
  const [orbital, setOrbital] = useState(() => Math.min(Math.max(p.orbital ?? 1, 1), p.orbitals.length));
  const [grid, setGrid] = useState<GridRaw>(() => gridToRaw(defaultGrid(p.nuclei, 0.4)));
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const triple = (key: "origin" | "points", at: number, text: string) =>
    setGrid({ ...grid, [key]: grid[key].map((v, i) => (i === at ? text : v)) as GridRaw["origin"] });
  const submit = () => {
    const parsed = gridFromRaw(grid);
    setIssues(parsed.ok ? [] : parsed.error);
    if (parsed.ok) p.onSubmit({ quantity, orbital, grid: parsed.value });
  };
  return (
    <section className="ui-panel" aria-label="New field">
      <Heading level={3}>New field</Heading>
      <Radio name="quantum-quantity" legend="Quantity" value={quantity} onChange={(v) => setQuantity(v as FieldQuantity)}
        options={[{ value: "density", label: "Electron density" }, { value: "orbital", label: "Orbital" }]} />
      {quantity === "orbital" && <OrbitalSelector orbitals={p.orbitals} value={orbital} onChange={setOrbital} />}
      <fieldset>
        <legend>Grid (bohr)</legend>
        <div className="ui-row">
          {(["x", "y", "z"] as const).map((name, i) => (
            <div key={name} className="ui-stack">
              <Label htmlFor={`quantum-origin-${name}`}>Origin {name}</Label>
              <Input id={`quantum-origin-${name}`} value={grid.origin[i]!} onChange={(v) => triple("origin", i, v)} />
              <Label htmlFor={`quantum-points-${name}`}>Points {name}</Label>
              <NumericInput id={`quantum-points-${name}`} rawValue={grid.points[i]!} onChange={(v) => triple("points", i, v)} />
            </div>
          ))}
          <div className="ui-stack">
            <Label htmlFor="quantum-spacing">Spacing</Label>
            <NumericInput id="quantum-spacing" rawValue={grid.spacing} onChange={(spacing) => setGrid({ ...grid, spacing })} />
          </div>
        </div>
      </fieldset>
      {issues.map((i) => <ErrorText key={i.path} id={`${i.path}-error`}>{i.message}</ErrorText>)}
      <ActionError error={p.error} onReload={p.onReload} />
      <Button variant="primary" busy={p.busy} disabled={!p.gate.enabled} disabledReason={p.gate.enabled ? undefined : p.gate.reason}
        onPress={submit}>
        Compute field
      </Button>
    </section>
  );
}

/** What each sentence of `interpretation` is about. */
const NOTES = ["Depends on", "Units", "Not included", "Orbital sign"];

function GridTable({ data }: { readonly data: FieldData }) {
  const format = useNumberFormat();
  const number = (value: number, unit: string) => (
    <><span data-value={String(value)} data-unit={unit}>{formatNumber(value, { format })}</span> {unitText(unit)}</>
  );
  const vector = (v: readonly number[]) => `(${v.join(", ")})`;
  return (
    <section className="ui-panel" aria-label="Field data">
      <table className="ui-table">
        <caption>{data.quantity === "density" ? "Electron density" : `Orbital ${data.orbital}`}</caption>
        <tbody>
          <tr><th scope="row">Unit</th><td>{unitText(data.units)}</td></tr>
          <tr><th scope="row">First point</th><td>{vector(data.grid.origin)} bohr</td></tr>
          <tr><th scope="row">Step between points</th><td>{data.grid.axes.map(vector).join(" ")} bohr</td></tr>
          <tr><th scope="row">Points</th><td>{data.grid.shape.join(" x ")}</td></tr>
          <tr data-row="integral"><th scope="row">Grid integral</th><td>{number(data.integral, data.integralUnits)}</td></tr>
          <tr data-row="min"><th scope="row">Minimum</th><td>{number(data.min, data.units)}</td></tr>
          <tr data-row="max"><th scope="row">Maximum</th><td>{number(data.max, data.units)}</td></tr>
        </tbody>
      </table>
    </section>
  );
}

export type FieldRunViewProps = {
  readonly error: ApiError | null;
  /** `null` when this run cannot start a field (a field run, or an SCF run without orbitals). */
  readonly form: FieldFormProps | null;
  /** The reason the form is absent for an SCF run. */
  readonly blocked: string | null;
  /** `null` when no field was asked for. */
  readonly field: ViewState<FieldResult> | null;
  readonly view: FieldViewState | null;
  readonly surfaces: SurfaceState;
  readonly theme: "light" | "dark";
  onIso(iso: number): void;
  onAxis(axis: Axis): void;
  onSlice(index: number): void;
  onFigure: ElectronicFieldViewportProps["onFigure"];
  onReload(): void;
  readonly paint?: ElectronicFieldViewportProps["paint"];
};

function Result(p: FieldRunViewProps & { readonly result: FieldResult }) {
  const { attempt, data } = p.result;
  if (data === null || p.view === null) {
    return (
      <section className="ui-panel" aria-label="Field job">
        <Text>Field job: {STATE_WORDS[attempt.state]}{attempt.errorCode ? ` (${attempt.errorCode})` : ""}</Text>
        <Link href={`/quantum/runs/${attempt.id}`}>Open the field run</Link>
      </section>
    );
  }
  const validity = attempt.validity ?? "unavailable";
  return (
    <>
      <ValidityBadge status={validity} />
      <IsovalueField key={attempt.id} value={p.view.iso} unit={unitText(data.units)} onChange={p.onIso} />
      <ElectronicFieldViewport atoms={atomsOf(data.nuclei)} surfaces={p.surfaces} field={data.values} grid={data.grid}
        units={data.units} signed={data.quantity === "orbital"} validity={validity} axis={p.view.axis} slice={p.view.slice}
        theme={p.theme} onAxis={p.onAxis} onSlice={p.onSlice} onFigure={p.onFigure} {...(p.paint ? { paint: p.paint } : {})} />
      <GridTable data={data} />
      <DomainInspector title="Model" limits={[...limits, ...uncovered(data.limitations)]}
        sections={[{ id: "model", title: "How to read this", rows: [
          { label: "Method", value: data.method.toUpperCase() },
          { label: "Basis", value: `${data.basis.name} version ${data.basis.version}` },
          ...interpretation.map((text, i) => ({ label: NOTES[i] ?? "Also", value: text })),
        ] }]} />
    </>
  );
}

export function FieldRunView(p: FieldRunViewProps) {
  return (
    <div className="ui-stack">
      <Heading level={2}>Fields</Heading>
      {p.error && <RouteError error={p.error} onRetry={p.onReload} />}
      {p.blocked && (
        <section className="ui-panel" aria-label="New field">
          <Button variant="primary" disabled disabledReason={p.blocked} onPress={() => {}}>Compute field</Button>
        </section>
      )}
      {p.form && (
        <details>
          <summary>Advanced: choose the field and its grid</summary>
          <FieldForm {...p.form} />
        </details>
      )}
      {p.field?.state === "loading" && <Spinner label="Loading" />}
      {p.field?.state === "error" && <RouteError error={p.field.error} onRetry={p.onReload} />}
      {p.field?.state === "ready" && <Result {...p} result={p.field.value} />}
    </div>
  );
}
