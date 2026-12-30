import type { Edition } from "@bstudio/contracts";

export type RootAttributes = { edition: Edition | null; theme: "light" | "dark" | null };

// null theme means "follow the system setting" (W7).
export function rootAttributes(path: string, theme: "light" | "dark" | "system" | null): RootAttributes {
  const first = path.split("/")[1];
  return {
    edition: first === "materials" || first === "quantum" ? first : null,
    theme: theme === "light" || theme === "dark" ? theme : null,
  };
}

export function applyRootAttributes(root: HTMLElement, a: RootAttributes): void {
  if (a.edition) root.dataset.edition = a.edition;
  else delete root.dataset.edition;
  if (a.theme) root.dataset.theme = a.theme;
  else delete root.dataset.theme;
}
