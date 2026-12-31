// Checks data against a contract with validators compiled ahead of time (no eval, so the browser CSP holds).
// deno-lint-ignore no-sloppy-imports -- the generated file has its types beside it
import * as validators from "../generated/validators.js";
import constantsFile from "../constants.json" with { type: "json" };

export type ContractName = "config" | "structure-materials" | "structure-quantum" | "protocol" | "bsar-header" | "manifest"
  | "probe-config" | "create-project" | "update-project" | "put-draft" | "import-options" | "create-structure"
  | "recipe-input" | "submit-job" | "comparison-request" | "study-request" | "export-request"
  | "update-preferences" | "diagnostics-request" | "live-control" | "rerun";
export type ContractIssue = { readonly path: string; readonly code: string; readonly message: string };

export const constants: { readonly bohr_in_angstrom: number; readonly hartree_in_joule: number } = constantsFile;

const BY_NAME: Readonly<Record<ContractName, validators.Validator>> = {
  "config": validators.config,
  "structure-materials": validators.structure_materials,
  "structure-quantum": validators.structure_quantum,
  "protocol": validators.protocol,
  "bsar-header": validators.bsar_header,
  "manifest": validators.manifest,
  "probe-config": validators.probe_config,
  "create-project": validators.create_project,
  "update-project": validators.update_project,
  "put-draft": validators.put_draft,
  "import-options": validators.import_options,
  "create-structure": validators.create_structure,
  "recipe-input": validators.recipe_input,
  "submit-job": validators.submit_job,
  "comparison-request": validators.comparison_request,
  "study-request": validators.study_request,
  "export-request": validators.export_request,
  "update-preferences": validators.update_preferences,
  "diagnostics-request": validators.diagnostics_request,
  "live-control": validators.live_control,
  "rerun": validators.rerun,
};

export function validateContract(name: ContractName, data: unknown): { ok: true } | { ok: false; issues: readonly ContractIssue[] } {
  const validate = BY_NAME[name];
  if (validate(data)) return { ok: true };
  // A validator that says no always lists its errors, each with a message.
  const issues = validate.errors!.map((e) => ({ path: e.instancePath, code: e.keyword, message: e.message! }));
  return { ok: false, issues };
}
