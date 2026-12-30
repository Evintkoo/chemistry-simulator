import type { CapabilitiesResponse, Edition, Issue } from "@bstudio/contracts";
import type { DomainError, Result } from "@bstudio/domain-core";
import { canSubmit, type Connectivity } from "@bstudio/web-client";

export type Gate = { enabled: true } | { enabled: false; reason: string };

export function gateAction(caps: CapabilitiesResponse, edition: Edition, action: string, net: Connectivity): Gate {
  if (!canSubmit(net)) return { enabled: false, reason: "Server not reachable" };
  const worker = caps.editions.find((e) => e.edition === edition);
  if (!worker?.actions.includes(action)) return { enabled: false, reason: "Not supported by this worker" };
  // A row measured on another worker counts as not run, so only this worker's rows can block.
  if (caps.references.some((r) => r.engineDigest === worker.workerDigest && r.status === "fail")) {
    return { enabled: false, reason: "Reference check failed for this worker" };
  }
  return { enabled: true };
}

export function gateIssues(r: Result<unknown, DomainError>): readonly Issue[] {
  return r.ok ? [] : (r.error.issues ?? []);
}

export function figureName(attemptId: string, figure: string, ext: "csv" | "png"): string {
  return `${attemptId}-${figure}.${ext}`;
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
