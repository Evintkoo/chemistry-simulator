import type { ReactNode } from "react";
import type { Issue, ResourceEstimateCardProps } from "@bstudio/contracts";
import { Button, Checkbox, ExperimentForm, FormField, ModelCapabilityPicker, NumericInput, SegmentedControl, Select } from "@bstudio/ui";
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
  { value: "nve", label: "Atoms in motion (MD)" },
  { value: "mc", label: "Random moves (Monte Carlo)" },
  { value: "relax", label: "Settling (relaxation)" },
];
const TEMPERATURES = [{ value: "0.7", label: "Cool" }, { value: "1.2", label: "Warm" }, { value: "2.5", label: "Hot" }];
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

  const number = (key: TextField, label: string, help?: string): ReactNode => {
    if (!shown.has(key)) return null;
    const path = PATHS[key]!;
    // The server names the MC temperature by its sampler path.
    const error = errorAt(path) || (key === "temperature" && mc ? errorAt("/sampler/temperature") : "");
    return (
      <FormField id={path} label={label} {...(help ? { help } : {})} {...(error ? { error } : {})}>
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
      id: "settings", title: "Settings", content: (
        <div className="ui-stack">
          <FormField id="template" label="Template" help="What to simulate.">
            {(field) => <Select {...field} value={raw.ensemble} options={TEMPLATES} onChange={(v) => p.onTemplate(v as LjRaw["ensemble"])} />}
          </FormField>
          {shown.has("temperature") && (
            <SegmentedControl label="Temperature preset" value={raw.temperature} options={TEMPERATURES}
              onChange={(v) => set("temperature", v)} />
          )}
          {raw.ensemble === "mc" ? number("temperature", "Temperature (ε/kB)", "Higher is hotter. The run holds this temperature.")
            : number("temperature", "Starting temperature (ε/kB)", "Higher is hotter: the atoms start out faster, then settle lower.")}
          {number("steps", "Steps", "How long to run.")}
          {number("moves", "Moves", "How long to run.")}
          {number("maxSteps", "Maximum steps", "It stops sooner once the forces are small enough.")}
        </div>
      ),
    },
    {
      id: "advanced", title: "Advanced", advanced: true, content: (
        <div className="ui-stack">
          <ModelCapabilityPicker options={[{ value: "lj_12_6", label: "Lennard-Jones 12-6" }]} value="lj_12_6" onChange={() => {}} />
          {number("sigma", "Atom width σ")}
          {number("epsilon", "Attraction strength ε")}
          {number("cutoff", "Cutoff (σ)")}
          {choice("cutoffMode", "cutoff-mode", "Cutoff treatment", CUTOFF_MODES)}
          {number("seed", "Seed")}
          {number("dt", "Timestep (τ)")}
          {number("initialStep", "Initial move size (σ)")}
          {shown.has("tuneMoves") ? (
            <Checkbox id="tune-moves" label="Tune the move size during warmup" checked={raw.tuneMoves} onChange={(v) => set("tuneMoves", v)} />
          ) : null}
          {number("forceTol", "Force tolerance (ε/σ)")}
          {number("energyTol", "Energy tolerance (ε)")}
          {number("warmup", `Warmup ${unit}`)}
          {number("thermoStride", `Thermodynamics stride (${unit})`)}
          {number("trajectoryStride", `Trajectory stride (${unit})`)}
          {mc ? <p>Monte Carlo uses direct pairs</p> : choice("neighbors", "neighbors", "Neighbor search", NEIGHBORS)}
          {raw.neighbors === "verlet" ? number("skin", "Verlet skin (σ)") : null}
          {shown.has("removeCom") ? (
            <Checkbox id="remove-com" label="Remove center of mass motion" checked={raw.removeCom} onChange={(v) => set("removeCom", v)} />
          ) : null}
          {number("memoryMib", "Memory budget (MiB)")}
        </div>
      ),
    },
  ];

  return (
    <ExperimentForm sections={sections} issues={p.issues} estimate={p.estimate} submitting={p.submitting}
      blockedReason={p.blockedReason} onSubmit={p.onSubmit}
      secondary={(
        <>
          <Button variant="secondary" onPress={p.onValidate}>Validate</Button>
          {p.validated ? <span role="status">{p.validated}</span> : null}
        </>
      )} />
  );
}
