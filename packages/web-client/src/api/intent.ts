import type { Result } from "@bstudio/domain-core";
import type { ApiError } from "./problem.ts";

export function intentKey(store: Map<string, string>, intent: string): string {
  const existing = store.get(intent);
  if (existing !== undefined) return existing;
  const key = crypto.randomUUID();
  store.set(intent, key);
  return key;
}

export function settleIntent(store: Map<string, string>, intent: string): void {
  store.delete(intent);
}

// The key is kept while a repeat of the same intent could still be needed.
export async function sendOnce<T>(
  store: Map<string, string>,
  intent: string,
  send: (key: string) => Promise<Result<T, ApiError>>,
): Promise<Result<T, ApiError>> {
  const result = await send(intentKey(store, intent));
  if (result.ok || !result.error.recoverable) settleIntent(store, intent);
  return result;
}
