import type { Edition, ProjectListProps, ProjectListResponse } from "@bstudio/contracts";
import type { EditionModule, Starter } from "../../../app/editionRegistry.ts";

export type StarterCard = { edition: Edition; starter: Starter };

// The server's order is kept: newest first.
export function toProjectRows(p: ProjectListResponse): ProjectListProps["items"] {
  return p.items;
}

export function starterCards(modules: ReadonlyMap<Edition, EditionModule>): StarterCard[] {
  return [...modules.values()].flatMap((m) => m.starters.map((starter) => ({ edition: m.edition, starter })));
}
