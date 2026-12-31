// A simulation named by the app follows the molecule it runs. A rename that fails leaves the old name: the run matters.
import type { QuantumStructure } from "@bstudio/contracts";
import type { Api } from "@bstudio/web-client";
import { freeName } from "../../../features/projects/model/simulations.ts";
import { newName, untouched } from "./naming.ts";

/** The version the app's last rename left, kept in this browser. */
const key = (projectId: string) => `bstudio.named.${projectId}`;

export async function renameForMolecule(api: Pick<Api, "getProject" | "listProjects" | "updateProject">, projectId: string,
  was: QuantumStructure, structure: QuantumStructure): Promise<void> {
  const project = await api.getProject(projectId);
  if (!project.ok) return;
  const ours = localStorage.getItem(key(projectId));
  const name = newName(project.value.name, was, structure);
  if (name === null || !untouched(project.value.rowVersion, ours === null ? null : Number(ours))) return;
  const found = await api.listProjects({ q: name, limit: 100 });
  if (!found.ok) return;
  const renamed = await api.updateProject(projectId, { name: freeName(name, found.value.items.map((i) => i.name)) },
    { ifMatch: project.value.rowVersion });
  if (renamed.ok) localStorage.setItem(key(projectId), String(renamed.value.rowVersion));
}
