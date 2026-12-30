// Figure downloads. File names carry the attempt id, never a project name (FR-8).
import type { Api } from "@bstudio/web-client";
import { download, figureName } from "../../../app/editionKit.ts";

export const RUN_ROUTE = "/materials/runs/:aid";

export function saveFigure(api: Api, attemptId: string, figure: string, data: string | Blob, route = RUN_ROUTE): void {
  const ext = typeof data === "string" ? "csv" : "png";
  api.log.debug("client_figure_exported", { code: ext, route });
  download(typeof data === "string" ? new Blob([data], { type: "text/csv" }) : data, figureName(attemptId, figure, ext));
}
