// The experiment designer without its data access.
import { useMemo, useState } from "react";
import { SimulationStage } from "@bstudio/ui-science";
import type { CapabilitiesResponse, QuantumStructure, RecipeValidation, StructureRevision } from "@bstudio/contracts";
import { EmptyState, Heading, Link, Spinner } from "@bstudio/ui";
import type { ApiError, Connectivity } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { gateAction } from "../../../app/editionKit.ts";
import { RouteError } from "../../../app/errors.tsx";
import type { Action } from "../../../app/useAction.ts";
import type { FlowState } from "../../../app/useFlow.ts";
import type { ServerDraft } from "../../../features/drafts/application/useServerDraft.ts";
import { structureData } from "../../../features/projects/model/examples.ts";
import { DraftStatus } from "../../../features/drafts/ui/DraftStatus.tsx";
import { eriBytes, providerMemory, recipeIssues, toRecipeInput } from "../model/basisForm.ts";
import type { DesignerData, designerIntents } from "../model/designerPage.ts";
import { electrons, symbolOf } from "../model/moleculeForm.ts";
import { starterH2, type QcDraft, type QcRaw } from "../model/starter.ts";
import { BasisMethodForm } from "./BasisMethodForm.tsx";

export type DesignerViewProps = {
  readonly projectId: string;
  readonly data: FlowState<DesignerData>;
  readonly capabilities: CapabilitiesResponse | undefined;
  readonly capabilitiesError: ApiError | null;
  readonly connectivity: Connectivity;
  readonly action: Action;
  readonly intents: ReturnType<typeof designerIntents>;
  readonly sync: ServerDraft;
  readonly validation: RecipeValidation | null;
  setValidation(v: RecipeValidation | null): void;
};

function initialRaw(draft: QcDraft | null, defaultMemoryMib: number): QcRaw {
  const memoryMib = String(defaultMemoryMib);
  if (!draft) return { ...starterH2, memoryMib };
  // The draft also names its structure, which is not a form field.
  const saved = Object.fromEntries(Object.entries(draft).filter(([key]) => key !== "structureId")) as Partial<QcRaw>;
  return { ...starterH2, memoryMib, ...saved };
}

type FormProps = DesignerViewProps & {
  readonly revision: StructureRevision;
  readonly draft: QcDraft | null;
  readonly recipeBase: string | null;
  readonly caps: CapabilitiesResponse;
};

function Form(p: FormProps) {
  const [raw, setRaw] = useState(() => initialRaw(p.draft, p.caps.limits.defaultMemoryMib));
  const structure = p.revision.structure as QuantumStructure;
  const worker = p.caps.editions.find((e) => e.edition === "quantum");
  const sets = worker?.basisSets ?? [];
  const set = sets.find((s) => s.name === raw.basis) ?? null;
  const zs = structure.atoms.map((a) => a.z);
  const input = toRecipeInput(raw, p.revision.id, sets, zs);
  const recipe = input.ok ? input.value : null;
  const caps = { actions: worker?.actions ?? [], basisSets: sets };
  const issues = input.ok ? recipeIssues(structure, input.value, caps) : input.error;
  const count = set ? zs.reduce((n, z) => n + set.shells.filter((s) => s.z === z).reduce((m, s) => m + (s.l === 0 ? 1 : 3), 0), 0) : null;
  const occupied = electrons(zs, String(structure.charge), String(structure.multiplicity));
  const gate = gateAction(p.caps, "quantum", "scf", p.connectivity);
  const shells = [...new Set(zs)].map((z) => {
    const own = set?.shells.filter((s) => s.z === z) ?? [];
    return { symbol: symbolOf(z), shells: own.map((s) => (s.l === 0 ? "s" : "p")).join(" ") || "none" };
  });
  const molecule = useMemo(() => structureData(structure), [structure]);
  const change = (next: QcRaw) => {
    setRaw(next);
    p.setValidation(null);
    p.sync.edit("recipe", { baseRevisionId: p.recipeBase, value: { ...next, structureId: p.revision.id } });
  };
  const takeServer = () => {
    const theirs = p.sync.state.server?.recipe as { value: QcDraft } | null | undefined;
    p.sync.useServer();
    setRaw(initialRaw(theirs?.value ?? null, p.caps.limits.defaultMemoryMib));
    p.setValidation(null);
  };
  return (
    <>
      <DraftStatus sync={p.sync} onUseServer={takeServer} />
      <BasisMethodForm
        raw={raw}
        stage={<SimulationStage label="Molecule" height="100%" data={molecule} />}
        basisNames={sets.map((s) => s.name)}
        set={set}
        shellsPerElement={shells}
        aoCount={count}
        nOcc={occupied.ok ? occupied.value.nOcc : null}
        eri={count === null ? null : { dense: eriBytes(count, "dense"), packed: eriBytes(count, "packed"), direct: eriBytes(count, "direct") }}
        memoryMib={input.ok ? providerMemory(structure, input.value, caps) : null}
        issues={issues}
        blockedReason={gate.enabled ? (issues[0]?.message ?? null) : gate.reason}
        busy={p.action.busy}
        validated={p.validation === null ? null : p.validation.ok
          ? "The server accepts this recipe."
          : `The server refuses this recipe: ${p.validation.issues.map((i) => i.message).join("; ")}`}
        onChange={change}
        onValidate={() => { if (recipe) void p.intents.validate(recipe); }}
        // Blocked unless the settings read as a recipe.
        onSubmit={() => void p.intents.submit(recipe!)}
      />
    </>
  );
}

export function DesignerView(p: DesignerViewProps) {
  const { data, capabilities } = p;
  const error = data.state === "error" ? data.error : p.capabilitiesError;
  return (
    <>
      <Heading level={1}>{data.state === "ready" ? `New calculation: ${data.value.name}` : "New calculation"}</Heading>
      <ActionError error={p.action.error} onReload={p.action.reload} />
      {error && <RouteError error={error} onRetry={p.action.reload} />}
      {!error && (data.state === "loading" || !capabilities) && <Spinner label="Loading" />}
      {data.state === "ready" && capabilities && (data.value.structure
        ? <Form {...p} revision={data.value.structure} draft={data.value.draft} recipeBase={data.value.recipeBase} caps={capabilities} />
        : (
          <EmptyState title="No molecule yet" body="Commit a molecule before choosing a method."
            action={<Link href={`/quantum/projects/${p.projectId}/structure`}>Open the molecule editor</Link>} />
        ))}
    </>
  );
}
