// A simulation named by the app follows the molecule it runs. A rename that fails leaves the old name: the run matters.
import type { QuantumStructure } from "@bstudio/contracts";
import type { Api } from "@bstudio/web-client";
import { freeName } from "../../../features/projects/model/simulations.ts";
import { newName } from "./naming.ts";

export async function renameForMolecule(api: Pick<Api, "getProject" | "listProjects" | "updateProject">, projectId: string,
  structure: QuantumStructure): Promise<void> {
  const project = await api.getProject(projectId);
  const name = project.ok ? newName(project.value.name, structure) : null;
  if (!project.ok || name === null) return;
  const found = await api.listProjects({ q: name, limit: 100 });
  if (!found.ok) return;
  await api.updateProject(projectId, { name: freeName(name, found.value.items.map((i) => i.name)) }, { ifMatch: project.value.rowVersion });
}
