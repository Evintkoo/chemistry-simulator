import { useRef } from "react";

/** Same content: plain objects and arrays are walked, typed arrays and anything else compared as themselves. */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    return false;
  }
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((key) => sameData((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

/**
 * The first value with this content. A parent may wrap the same frame in a new object on every render;
 * that must not count as a new state.
 */
export function useStable<T>(value: T): T {
  const kept = useRef(value);
  if (!sameData(kept.current, value)) kept.current = value;
  return kept.current;
}
