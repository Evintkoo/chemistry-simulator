import type { Edition } from "@bstudio/contracts";

export const keys = {
  all: (): readonly unknown[] => ["app"],
  item: (edition: Edition | "all", kind: string, id: string, revision: number | string): readonly unknown[] =>
    ["app", edition, kind, id, revision],
};
