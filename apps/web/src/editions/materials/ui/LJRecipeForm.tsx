import type { ReactNode } from "react";
import type { Issue, ResourceEstimateCardProps } from "@bstudio/contracts";
import { Button, Checkbox, ExperimentForm, FormField, ModelCapabilityPicker, NumericInput, Select } from "@bstudio/ui";
import { PATHS, visibleFields, type LjRaw } from "../model/ljForm.ts";

export type LJRecipeFormProps = {
  readonly value: LjRaw;
  readonly issues: readonly Issue[];
  readonly estimate: ResourceEstimateCardProps;
  readonly submitting: boolean;
  readonly blockedReason: string | null;
  /** What the server said to the last "Validate". */
  readonly validated: string | null;
  onChange(v: LjRaw): void;
  onTemplate(ensemble: LjRaw["ensemble"]): void;
  onValidate(): void;
  onSubmit(): void;
};

type TextField = { [K in keyof LjRaw]: LjRaw[K] extends string ? K : never }[keyof LjRaw];

const TEMPLATES = [
  { value: "nve", label: "Molecular dynamics, NVE" },
  { value: "mc", label: "Monte Carlo, NVT" },
  { value: "relax", label: "Relaxation" },
];
const CUTOFF_MODES = [
  { value: "force_shift", label: "Force shift" },
  { value: "energy_shift", label: "Energy shift" },
  { value: "truncate", label: "Truncate" },
];
const NEIGHBORS = [{ value: "verlet", label: "Verlet list" }, { value: "direct", label: "Direct pairs" }];

export function LJRecipeForm(p: LJRecipeFormProps) {
  const raw = p.value;
  const shown = visibleFields(raw.ensemble);
  const mc = raw.ensemble === "mc";
  const unit = mc ? "moves" : "steps";
  const errorAt = (path: string) => p.issues.filter((i) => i.path === path).map((i) => i.message).join("; ");
  const set = <K extends keyof LjRaw>(key: K, value: LjRaw[K]) => p.onChange({ ...raw, [key]: value });

  const number = (key: TextField, label: string): ReactNode => {
    if (!shown.has(key)) return null;
    const path = PATHS[key]!;
    // The server names the MC temperature by its sampler path.
    const error = errorAt(path) || (key === "temperature" && mc ? errorAt("/sampler/temperature") : "");
    return (
      <FormField id={path} label={label} {...(error ? { error } : {})}>
        {(field) => <NumericInput {...field} rawValue={raw[key] as string} onChange={(text) => set(key, text)} />}
      </FormField>
    );
  };
  const choice = (key: "cutoffMode" | "neighbors", id: string, label: string, options: typeof NEIGHBORS) => (
    <FormField id={id} label={label}>
      {(field) => <Select {...field} value={raw[key]} options={options} onChange={(v) => set(key, v as never)} />}
    </FormField>
  );

  const sections = [
    {
      id: "model", title: "Model", content: (
        <div className="ui-stack">
          <FormField id="template" label="Template">
            {(field) => <Select {...field} value={raw.ensemble} options={TEMPLATES} onChange={(v) => p.onTemplate(v as LjRaw["ensemble"])} />}
          </FormField>
          <ModelCapabilityPicker options={[{ value: "lj_12_6", label: "Lennard-Jones 12-6" }]} value="lj_12_6" onChange={() => {}} />
          {number("sigma", "Sigma")}
          {number("epsilon", "Epsilon")}
          {number("cutoff", "Cutoff (sigma)")}
          {choice("cutoffMode", "cutoff-mode", "Cutoff treatment", CUTOFF_MODES)}
        </div>
      ),
    },
    {
      id: "sampling", title: "Sampling", content: (
        <div className="ui-stack">
          {number("temperature", "Temperature (epsilon/k_B)")}
          {number("seed", "Seed")}
          {number("dt", "Timestep (tau)")}
          {number("steps", "Steps")}
          {number("moves", "Moves")}
          {number("initialStep", "Initial move size (sigma)")}
          {shown.has("tuneMoves") ? (
            <Checkbox id="tune-moves" label="Tune the move size during warmup" checked={raw.tuneMoves} onChange={(v) => set("tuneMoves", v)} />
          ) : null}
          {number("forceTol", "Force tolerance (epsilon/sigma)")}
          {number("energyTol", "Energy tolerance (epsilon)")}
          {number("maxSteps", "Maximum steps")}
          {number("warmup", `Warmup ${unit}`)}
          {number("thermoStride", `Thermodynamics stride (${unit})`)}
          {number("trajectoryStride", `Trajectory stride (${unit})`)}
        </div>
      ),
    },
    {
      id: "advanced", title: "Advanced", advanced: true, content: (
        <div className="ui-stack">
          {mc ? <p>Monte Carlo uses direct pairs</p> : choice("neighbors", "neighbors", "Neighbor search", NEIGHBORS)}
          {raw.neighbors === "verlet" ? number("skin", "Verlet skin (sigma)") : null}
          {shown.has("removeCom") ? (
            <Checkbox id="remove-com" label="Remove centre of mass motion" checked={raw.removeCom} onChange={(v) => set("removeCom", v)} />
          ) : null}
          {number("memoryMib", "Memory budget (MiB)")}
        </div>
      ),
    },
    {
      id: "check", title: "Check", content: (
        <div className="ui-row">
          <Button variant="secondary" onPress={p.onValidate}>Validate</Button>
          {p.validated ? <span role="status">{p.validated}</span> : null}
        </div>
      ),
    },
  ];

  return (
    <ExperimentForm sections={sections} issues={p.issues} estimate={p.estimate} submitting={p.submitting}
      blockedReason={p.blockedReason} onSubmit={p.onSubmit} />
  );
}
