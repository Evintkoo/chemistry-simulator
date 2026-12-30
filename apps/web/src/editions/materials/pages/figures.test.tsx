import { expect, it } from "vitest";
import { createApi, createClientLog } from "@bstudio/web-client";
import { saveFigure } from "./figures.ts";

it("logs exactly the code and the route of a download, and names the file after the attempt", () => {
  const log = createClientLog({ level: "debug", now: () => 1 });
  const api = createApi({ baseUrl: "", fetchImpl: fetch, log, onServerVersion: () => {} });
  const names: string[] = [];
  const listen = (e: MouseEvent) => {
    names.push((e.target as HTMLAnchorElement).download);
    e.preventDefault();
  };
  document.addEventListener("click", listen, true);
  saveFigure(api, "a1", "rdf", "r,g\r\n");
  saveFigure(api, "a1", "rdf", new Blob(["x"]));
  document.removeEventListener("click", listen, true);
  expect(names).toEqual(["a1-rdf.csv", "a1-rdf.png"]);
  expect(log.entries()).toEqual([
    { ts: 1, level: "debug", event: "client_figure_exported", code: "csv", route: "/materials/runs/:aid" },
    { ts: 1, level: "debug", event: "client_figure_exported", code: "png", route: "/materials/runs/:aid" },
  ]);
});
