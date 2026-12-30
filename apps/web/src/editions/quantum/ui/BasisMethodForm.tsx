import type { ReactNode } from "react";
// DS-DQ03: the method is fixed; the basis comes from the worker's catalog and is submitted by name.
import type { BasisSet, Issue } from "@bstudio/contracts";
import { Button, Checkbox, DomainInspector, FormField, NumericInput, Select, Panel, StageLayout } from "@bstudio/ui";
import { limits } from "../content.ts";
import type { QcRaw } from "../model/starter.ts";

// Plain words first; the name of the basis set stays beside them.
const BASIS_WORDS: Record<string, string> = { "sto-3g": "Quick (STO-3G)", "6-31g": "Better (6-31G)" };

export type BasisMethodFormProps = {
  readonly raw: QcRaw;
  readonly basisNames: readonly string[];
  readonly set: BasisSet | null;
  readonly shellsPerElement: readonly { symbol: string; shells: string }[];
  readonly aoCount: number | null;
  readonly nOcc: number | null;
  readonly eri: Readonly<Record<QcRaw["provider"], number>> | null;
  readonly memoryMib: Readonly<Record<QcRaw["provider"], number>> | null;
  readonly issues: readonly Issue[];
  readonly blockedReason: string | null;
  readonly busy: boolean;
  readonly validated: string | null;
  /** The molecule, drawn large beside the settings. */
  readonly stage?: ReactNode;
  onChange(raw: QcRaw): void;
  onValidate(): void;
  onSubmit(): void;
};

const NUMBERS = [
  ["energyTol", "/scf/energy_tol_hartree", "Energy tolerance (hartree)"],
  ["rmsTol", "/scf/density_rms_tol", "Density RMS tolerance"],
  ["residualTol", "/scf/residual_tol", "Residual tolerance"],
  ["maxIterations", "/scf/max_iterations", "Maximum iterations"],
  ["damping", "/scf/damping", "Damping"],
  ["screening", "/integrals/screening_threshold", "Screening threshold"],
  ["overlapThreshold", "/algebra/overlap_eigenvalue_threshold", "Overlap eigenvalue threshold"],
  ["memoryMib", "/execution/memory_budget_mib", "Memory budget (MiB)"],
  ["seed", "/seed", "Seed"],
] as const;

const PROVIDERS = ["dense", "packed", "direct"] as const;

export function BasisMethodForm(p: BasisMethodFormProps) {
  const error = (path: string) => p.issues.filter((i) => i.path === path).map((i) => i.message).join("; ");
  const withError = (path: string) => (error(path) ? { error: error(path) } : {});
  const set = (change: Partial<QcRaw>) => p.onChange({ ...p.raw, ...change });
  const rows = (values: BasisMethodFormProps["eri"], unit: string) =>
    PROVIDERS.map((provider) => ({ label: provider, value: values ? String(values[provider]) : "—", unit }));
  return (
    <div className="ui-stack">
      <StageLayout
        label="Molecule"
        stage={p.stage}
        panelLabel="Settings"
        panel={(
          <Panel title="Settings"><form className="ui-stack" noValidate onSubmit={(e) => e.preventDefault()}>
      <FormField id="/basis" label="Basis" help="How finely the electrons are described. A finer description is slower." {...withError("/basis")}>
        {(a) => <Select {...a} value={p.raw.basis} onChange={(basis) => set({ basis })} options={p.basisNames.map((n) => ({ value: n, label: BASIS_WORDS[n] ?? n }))} />}
      </FormField>
            <details>
              <summary>Advanced</summary>
              <div className="ui-stack">
      <FormField id="/integrals/provider" label="Integral provider">
        {(a) => (
          <Select {...a} value={p.raw.provider} onChange={(v) => set({ provider: v as QcRaw["provider"] })}
            options={PROVIDERS.map((v) => ({ value: v, label: v }))} />
        )}
      </FormField>
      {NUMBERS.map(([key, path, label]) => (
        <FormField key={key} id={path} label={label} {...withError(path)}>
          {(a) => <NumericInput {...a} rawValue={p.raw[key]} onChange={(v) => set({ [key]: v })} />}
        </FormField>
      ))}
      <Checkbox id="diis" label="DIIS" checked={p.raw.diis} onChange={(diis) => set({ diis })} />
              </div>
            </details>
      {p.issues.length > 0 && (
        <ul aria-label="Problems">{p.issues.map((i) => <li key={`${i.path} ${i.code}`}>{i.message}</li>)}</ul>
      )}
      {p.validated && <p role="status">{p.validated}</p>}
      <div className="ui-run-bar">
        <Button variant="primary" busy={p.busy} disabled={p.blockedReason !== null}
          {...(p.blockedReason === null ? {} : { disabledReason: p.blockedReason })} onPress={p.onSubmit}>
          Run live
        </Button>
        <Button variant="secondary" busy={p.busy} onPress={p.onValidate}>Validate</Button>
      </div>
          </form></Panel>
        )}
      />
      <details className="ui-details">
        <summary>Details</summary>
        <p>Method: RHF</p>
      <DomainInspector title="Model" limits={limits}
        sections={[
          {
            id: "basis", title: "Basis",
            rows: p.set ? [
              { label: "Name", value: p.set.name },
              { label: "Version", value: p.set.version },
              { label: "Source", value: p.set.source },
              { label: "SHA-256", value: p.set.sha256 },
              ...p.shellsPerElement.map((s) => ({ label: `Shells on ${s.symbol}`, value: s.shells })),
              { label: "Basis functions (AO)", value: p.aoCount === null ? "—" : String(p.aoCount) },
              { label: "Occupied orbitals", value: p.nOcc === null ? "—" : String(p.nOcc) },
            ] : [],
          },
          { id: "eri", title: "Two-electron integrals", rows: rows(p.eri, "bytes") },
          { id: "memory", title: "Estimated memory", rows: rows(p.memoryMib, "MiB") },
        ]} />
      </details>
    </div>
  );
}
