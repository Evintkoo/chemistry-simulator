import type { BasisCatalog } from "@bstudio/contracts";
import catalog from "@bstudio/domain-core/data/basis-catalog.json" with { type: "json" };
import { capabilities, structureRevision } from "../../../../../../tests/web/fixtures.ts";
import { h2Structure, starterH2 } from "../model/starter.ts";
import { initialSync } from "../../../features/drafts/model/draftSync.ts";
import type { BasisMethodFormProps } from "../ui/BasisMethodForm.tsx";
import type { DesignerViewProps } from "../ui/DesignerView.tsx";

const nothing = () => {};
const done = async () => {};
export const basisSets = (catalog as BasisCatalog).entries;

export const formProps: BasisMethodFormProps = {
  raw: { ...starterH2, memoryMib: "1024" },
  basisNames: ["sto-3g", "6-31g"],
  set: basisSets.find((s) => s.name === "sto-3g")!,
  shellsPerElement: [{ symbol: "H", shells: "1 s" }],
  aoCount: 2, nOcc: 1,
  eri: { dense: 128, packed: 48, direct: 0 },
  memoryMib: { dense: 65, packed: 65, direct: 65 },
  issues: [], blockedReason: null, busy: false, validated: null,
  onChange: nothing, onValidate: nothing, onSubmit: nothing,
};

export const quantumCapabilities = {
  ...capabilities,
  editions: [{ edition: "quantum" as const, engineVersion: "1", workerDigest: "sha256:0", actions: ["scf", "field"], features: [], basisSets }],
  references: [],
};

export const designerProps: DesignerViewProps = {
  projectId: "p",
  data: { state: "ready", value: { structure: { ...structureRevision, id: "s", structure: h2Structure }, draft: null, recipeBase: null, name: "Water" } },
  capabilities: quantumCapabilities,
  capabilitiesError: null,
  connectivity: { status: "live", lastConfirmedAt: null },
  action: { error: null, busy: false, run: done, reload: nothing },
  intents: { validate: done, submit: done },
  sync: { state: initialSync, edit: nothing, flush: nothing, settled: async () => "saved" as const, useServer: nothing, keepMine: nothing },
  validation: null,
  setValidation: nothing,
};
