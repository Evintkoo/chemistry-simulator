/** Test helper: renders into the real DOM with the theme loaded. */
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import "../../../design-tokens/theme.css";

export type Rendered = { container: HTMLElement; rerender(el: ReactNode): void; unmount(): void };

const mounted = new Set<Rendered>();

export function render(el: ReactNode): Rendered {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const result: Rendered = {
    container,
    rerender: (next) => flushSync(() => root.render(next)),
    unmount() {
      flushSync(() => root.unmount());
      container.remove();
      mounted.delete(result);
    },
  };
  mounted.add(result);
  result.rerender(el);
  return result;
}

export function renderThemed(el: ReactNode, o: { theme?: "light" | "dark"; edition?: "materials" | "quantum" } = {}): Rendered {
  document.documentElement.dataset.theme = o.theme ?? "light";
  document.documentElement.dataset.edition = o.edition ?? "materials";
  return render(el);
}

/** Unmounts everything; call from afterEach. */
export function cleanup(): void {
  for (const rendered of [...mounted]) rendered.unmount();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.edition;
}
