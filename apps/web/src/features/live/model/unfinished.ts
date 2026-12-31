// Settings saved while the reader was changing them, and never run.
import type { ProjectDraft } from "@bstudio/contracts";

const same = (a: unknown, b: unknown) => a === b || (typeof a === "string" && a !== "" && Number(a) === Number(b));

/** The run's settings with the draft's own values over them, or null when the draft has nothing different. */
export function unfinished<T extends object>(draft: ProjectDraft | undefined, run: T): T | null {
  const value = (draft?.recipe as { value?: Partial<T> } | null | undefined)?.value;
  if (!value) return null;
  const merged = { ...run };
  let differs = false;
  for (const key of Object.keys(run) as (keyof T)[]) {
    const saved = value[key];
    if (saved === undefined || same(saved, run[key])) continue;
    merged[key] = saved;
    differs = true;
  }
  return differs ? merged : null;
}
