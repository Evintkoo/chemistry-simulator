// A plain EditionModule value with empty pages, views and starters, for tests.
import type { EditionModule } from "./editionRegistry.ts";

const Empty = () => null;

export function moduleWith(overrides: Partial<EditionModule> = {}): EditionModule {
  return {
    edition: "materials", title: "Probe", summary: "Probe edition", navItems: () => [], starters: [],
    pages: { structure: Empty, experiment: Empty, study: Empty, reference: Empty },
    views: () => [], compareContent: () => null, parseRunExtras: () => ({}), parseCompareExtras: () => ({}),
    ...overrides,
  };
}

export function frozen<T>(x: T): T {
  if (x !== null && typeof x === "object") {
    Object.values(x).forEach(frozen);
    Object.freeze(x);
  }
  return x;
}
