export type Draft<T> = { present: T; past: readonly T[]; future: readonly T[]; base_revision: string | null; saved: T };
export type DraftAction<T> =
  | { type: "edit"; next: T } | { type: "undo" } | { type: "redo" }
  | { type: "saved"; revision: string } | { type: "load"; value: T; revision: string | null };

export const UNDO_STEPS = 50;

export function createDraft<T>(value: T, revision: string | null): Draft<T> {
  return { present: value, past: [], future: [], base_revision: revision, saved: value };
}

export function draftReducer<T>(s: Draft<T>, a: DraftAction<T>): Draft<T> {
  switch (a.type) {
    case "edit":
      if (a.next === s.present) return s;
      return { ...s, present: a.next, past: [...s.past, s.present].slice(-UNDO_STEPS), future: [] };
    case "undo": {
      if (s.past.length === 0) return s;
      return { ...s, present: s.past[s.past.length - 1] as T, past: s.past.slice(0, -1), future: [s.present, ...s.future] };
    }
    case "redo": {
      if (s.future.length === 0) return s;
      return { ...s, present: s.future[0] as T, past: [...s.past, s.present], future: s.future.slice(1) };
    }
    case "saved": return { ...s, base_revision: a.revision, saved: s.present };
    case "load": return createDraft(a.value, a.revision);
  }
}

export function isDirty<T>(s: Draft<T>): boolean {
  return s.present !== s.saved;
}
