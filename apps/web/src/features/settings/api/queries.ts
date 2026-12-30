import { queryOptions } from "@tanstack/react-query";
import { keys, type Api } from "@bstudio/web-client";
import { unwrap } from "../../../app/query.ts";

export const preferencesQuery = (api: Api) =>
  queryOptions({ queryKey: keys.item("all", "preferences", "me", 0), queryFn: ({ signal }) => unwrap(api.getPreferences({ signal })) });

export const capabilitiesQuery = (api: Api) =>
  queryOptions({ queryKey: keys.item("all", "capabilities", "me", 0), queryFn: ({ signal }) => unwrap(api.capabilities({ signal })) });
