import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { ProjectSummary, ProjectsQuery } from "@bstudio/contracts";
import { keys, type Api } from "@bstudio/web-client";
import type { Action } from "../../../app/useAction.ts";
import { unwrap } from "../../../app/query.ts";
import type { ProjectsSearch } from "../../../app/search.ts";

export function projectsQuery(api: Api, search: ProjectsSearch) {
  const query: ProjectsQuery = {
    ...(search.q ? { q: search.q } : {}),
    ...(search.archived ? { archived: true } : {}),
    ...(search.deleted ? { deleted: true } : {}),
    ...(search.cursor ? { cursor: search.cursor } : {}),
  };
  return queryOptions({
    queryKey: keys.item("all", "projects", JSON.stringify(query), 0),
    queryFn: ({ signal }) => unwrap(api.listProjects(query, { signal })),
    placeholderData: keepPreviousData,
  });
}

export const projectQuery = (api: Api, pid: string) =>
  queryOptions({ queryKey: keys.item("all", "project", pid, 0), queryFn: ({ signal }) => unwrap(api.getProject(pid, { signal })) });

// The ProjectList intents, each one request with the row version the user saw.
export function projectIntents(api: Api, action: Action, items: readonly ProjectSummary[]) {
  const find = (id: string) => items.find((p) => p.id === id);
  const update = (id: string, body: { name?: string; archived?: boolean }) => {
    const row = find(id);
    if (row) void action.run(() => api.updateProject(id, body, { ifMatch: row.rowVersion }));
  };
  return {
    onRename: (id: string, name: string) => update(id, { name }),
    onArchive: (id: string, archived: boolean) => update(id, { archived }),
    onDuplicate: (id: string) => {
      const row = find(id);
      if (row) void action.run(() => api.createProject({ name: `${row.name} copy`, edition: row.edition, duplicateOf: id }));
    },
    onDelete: (id: string) => void action.run(() => api.deleteProject(id)),
    onRestore: (id: string) => void action.run(() => api.restoreProject(id)),
  };
}
