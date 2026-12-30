import type { ExportDialogProps, ExportResponse } from "@bstudio/contracts";

export function exportView(e: ExportResponse | null, href: string): { status: ExportDialogProps["status"]; sha256: string | null; href: string | null } {
  if (!e) return { status: "idle", sha256: null, href: null };
  const done = e.state === "succeeded";
  return { status: e.state, sha256: done ? e.sha256 : null, href: done ? href : null };
}

export function exportPollMs(status: ExportDialogProps["status"]): 1000 | false {
  return status === "queued" || status === "running" ? 1000 : false;
}
