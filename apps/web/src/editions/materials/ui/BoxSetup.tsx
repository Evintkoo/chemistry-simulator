// The setup of a box run beside its stage: the few settings that matter, what differs from the run, and what to do.
import type { ReactNode } from "react";
import {
  Button, Checkbox, FormField, Inspector, InspectorSection, NumericInput, SegmentedControl, Select, SliderField, Stepper,
} from "@bstudio/ui";
import { PATHS, visibleFields, type LjRaw } from "../model/ljForm.ts";
import {
  ATOM_COUNTS, lengthOf, METHOD_WORDS, withLength, withMethod, type BoxSetup as Setup,
} from "../model/setup.ts";
import type { SetupAction } from "../../../features/live/model/setupActions.ts";
import "../../../features/live/ui/setup.css";

export type BoxSetupProps = {
  readonly setup: Setup;
  /** The old value of each changed setting. */
  readonly was: Readonly<Record<string, string>>;
  /** What is wrong, by setting; the rest under "". */
  readonly problems: Readonly<Record<string, string>>;
  readonly primary: SetupAction | null;
  readonly secondary: SetupAction | null;
  readonly busy: boolean;
  /** Why nothing can be run now. */
  readonly blocked: string | null;
  /** How long the preview takes, or how much is estimated, under the button. */
  readonly note: ReactNode;
  readonly estimate: ReactNode;
  readonly atomsHref: string;
  /** Set when the stage can show a start that is not calculated. */
  readonly preview: { readonly shown: boolean; onToggle(): void } | null;
  readonly running: boolean;
  onChange(setup: Setup): void;
  onUndo(): void;
  onAct(action: SetupAction): void;
};

const ACTION_WORDS: Record<SetupAction, string> = {
  again: "Run again", changes: "Run with changes", stop: "Stop and run with changes", update: "Update queued run",
  after: "Run after this one", keep: "Keep",
};
const TEMPERATURES = [{ value: "0.7", label: "Cool" }, { value: "1.2", label: "Warm" }, { value: "2.5", label: "Hot" }];
const LENGTHS = {
  nve: { unit: "steps", values: ["10000", "20000", "100000"] },
  mc: { unit: "moves", values: ["51200", "204800", "1024000"] },
  relax: { unit: "at most, steps", values: ["1000", "5000", "20000"] },
} as const;

type TextKey = { [K in keyof LjRaw]: LjRaw[K] extends string ? K : never }[keyof LjRaw];
const MORE: readonly (readonly [TextKey, string])[] = [
  ["sigma", "Atom width σ"], ["epsilon", "Attraction strength ε"], ["cutoff", "Cutoff (σ)"], ["seed", "Seed"],
  ["dt", "Timestep (τ)"], ["initialStep", "Initial move size (σ)"], ["forceTol", "Force tolerance (ε/σ)"],
  ["energyTol", "Energy tolerance (ε)"], ["warmup", "Warmup"], ["thermoStride", "Thermodynamics stride"],
  ["trajectoryStride", "Trajectory stride"], ["skin", "Verlet skin (σ)"], ["memoryMib", "Memory budget (MiB)"],
];

const IN_MORE: ReadonlySet<string> = new Set(["cutoffMode", "neighbors", "removeCom", "tuneMoves"]);

export function BoxSetup(p: BoxSetupProps) {
  const { setup, was, problems } = p;
  // A problem under "More settings" must not sit in a closed box while the button says to fix what is marked.
  const hidden = Object.keys(problems).filter((key) => MORE.some(([field]) => field === key) || IN_MORE.has(key)).length;
  const raw = setup.raw;
  const shown = visibleFields(raw.ensemble);
  const length = LENGTHS[raw.ensemble];
  const changed = Object.keys(was).length > 0;
  const set = <K extends keyof LjRaw>(key: K, value: LjRaw[K]) => p.onChange({ ...setup, raw: { ...raw, [key]: value } });
  const marks = (key: string) => ({
    ...(was[key] === undefined ? {} : { was: was[key]! }),
    ...(problems[key] ? { error: problems[key]! } : {}),
  });
  const text = (key: TextKey, label: string) => (shown.has(key) ? (
    <FormField key={key} id={`setup-${key}`} label={was[key] === undefined ? label : `${label} · was ${was[key]}`}
      {...(problems[key] ? { error: problems[key]! } : {})}>
      {(field) => <NumericInput {...field} rawValue={raw[key]} onChange={(v) => set(key, v)} />}
    </FormField>
  ) : null);
  const choice = (key: "cutoffMode" | "neighbors", label: string, options: readonly { value: string; label: string }[]) => (
    <FormField id={`setup-${key}`} label={was[key] === undefined ? label : `${label} · was ${was[key]}`}>
      {(field) => <Select {...field} value={raw[key]} options={options} onChange={(v) => set(key, v as never)} />}
    </FormField>
  );

  return (
    <Inspector label="Setup of this run">
      <InspectorSection title="Setup">
        <div className="setup-fields">
          <FormField id="setup-method" label={was.method === undefined ? "Method" : `Method · was ${was.method}`}>
            {(field) => (
              <Select {...field} value={raw.ensemble} options={Object.entries(METHOD_WORDS).map(([value, label]) => ({ value, label }))}
                onChange={(v) => p.onChange(withMethod(setup, v as LjRaw["ensemble"]))} />
            )}
          </FormField>
          {shown.has("temperature") && (
            <div className="setup-group">
              <SliderField label={raw.ensemble === "mc" ? "Temperature" : "Starting temperature"} unit="ε/kB" value={raw.temperature} min={0.1} max={5} step={0.05}
                help={raw.ensemble === "mc" ? "Higher is hotter. The run holds this temperature." : "Higher is hotter: the atoms start out faster, then settle lower."} {...marks("temperature")} onChange={(v) => set("temperature", v)} />
              <SegmentedControl label="Temperature preset" value={raw.temperature} options={TEMPERATURES}
                onChange={(v) => set("temperature", v)} />
            </div>
          )}
          <SliderField label="Density" unit="atoms per σ³" value={setup.density} min={0.05} max={1.1} step={0.01}
            help="Higher packs the atoms into a smaller box." disabled={setup.hand} {...marks("density")}
            onChange={(density) => p.onChange({ ...setup, density })} />
          <Stepper label="Atoms" value={setup.atoms} options={[...ATOM_COUNTS]} help="More atoms take longer."
            disabled={setup.hand} {...marks("atoms")} onChange={(atoms) => p.onChange({ ...setup, atoms })} />
          {setup.hand && (
            <div className="setup-fields">
              <p className="setup-note">These atoms were edited by hand.</p>
              <Button variant="secondary" onPress={() => p.onChange({
                ...setup, hand: false,
                atoms: ATOM_COUNTS.reduce((best, n) => (Math.abs(n - setup.atoms) < Math.abs(best - setup.atoms) ? n : best)),
              })}>Replace with a lattice</Button>
            </div>
          )}
          <div className="setup-group">
            <FormField id="setup-length" label={`Run length (${length.unit})${was.length === undefined ? "" : ` · was ${was.length}`}`}
              {...(problems.length ? { error: problems.length } : {})}>
              {(field) => <NumericInput {...field} rawValue={lengthOf(setup)} onChange={(v) => p.onChange(withLength(setup, v))} />}
            </FormField>
            <SegmentedControl label="Run length preset" value={lengthOf(setup)}
              options={length.values.map((value, i) => ({ value, label: ["Short", "Medium", "Long"][i]! }))}
              onChange={(v) => p.onChange(withLength(setup, v))} />
          </div>
          <details open={hidden > 0 || undefined}>
            <summary>More settings{hidden > 0 && ` (${hidden} to fix)`}</summary>
            <div>
              {MORE.map(([key, label]) => (key === "skin" && raw.neighbors !== "verlet" ? null : text(key, label)))}
              {choice("cutoffMode", "Cutoff treatment", [
                { value: "force_shift", label: "Force shift" }, { value: "energy_shift", label: "Energy shift" }, { value: "truncate", label: "Truncate" },
              ])}
              {shown.has("neighbors") && choice("neighbors", "Neighbor search", [{ value: "verlet", label: "Verlet list" }, { value: "direct", label: "Direct pairs" }])}
              {shown.has("removeCom") && (
                <Checkbox id="setup-remove-com" label="Remove centre of mass motion" checked={raw.removeCom} onChange={(v) => set("removeCom", v)} />
              )}
              {shown.has("tuneMoves") && (
                <Checkbox id="setup-tune-moves" label="Tune the move size during warmup" checked={raw.tuneMoves} onChange={(v) => set("tuneMoves", v)} />
              )}
              <a href={p.atomsHref}>Edit atoms…</a>
              {p.estimate}
            </div>
          </details>
          {Object.entries(problems).filter(([key]) => key === "" || !(key in PATHS || key in { density: 1, atoms: 1, length: 1 }))
            .map(([key, message]) => <p key={key} role="alert">{message}</p>)}
          {changed && (
            <p className="setup-changed">
              <span>
                {p.preview?.shown ? `The picture shows the new start.${p.running ? " The run goes on in the background." : ""}`
                  : "Changes apply to a new run. The picture still shows the run with the old values."}
              </span>
              {p.preview && <Button variant="secondary" onPress={p.preview.onToggle}>{p.preview.shown ? "Show the run" : "Show the new start"}</Button>}
              <Button variant="secondary" onPress={p.onUndo}>Undo changes</Button>
            </p>
          )}
          {(p.primary || p.secondary) && (
            <div className="setup-actions">
              {p.primary && (
                <Button variant="primary" busy={p.busy} disabled={p.blocked !== null} {...(p.blocked ? { disabledReason: p.blocked } : {})}
                  onPress={() => p.onAct(p.primary!)}>{ACTION_WORDS[p.primary]}</Button>
              )}
              {p.secondary && (
                <Button variant="secondary" disabled={p.secondary !== "keep" && (p.busy || p.blocked !== null)}
                  onPress={() => p.onAct(p.secondary!)}>{ACTION_WORDS[p.secondary]}</Button>
              )}
              {p.primary === "stop" && <p className="setup-note">The stopped run is kept as partial.</p>}
              {p.note && <p className="setup-note">{p.note}</p>}
            </div>
          )}
        </div>
      </InspectorSection>
    </Inspector>
  );
}
