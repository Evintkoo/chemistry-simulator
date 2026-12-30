// A user action: send, show the error or refresh what is on screen.
import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Result } from "@bstudio/domain-core";
import { keys, type ApiError } from "@bstudio/web-client";

export type Action = {
  readonly error: ApiError | null;
  readonly busy: boolean;
  run<T>(send: () => Promise<Result<T, ApiError>>, onOk?: (value: T) => void): Promise<void>;
  /** Drops the error and reads everything again. */
  reload(): void;
};

export function useAction(): Action {
  const queries = useQueryClient();
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(0);
  const run = useCallback(async <T,>(send: () => Promise<Result<T, ApiError>>, onOk?: (value: T) => void) => {
    setError(null);
    setPending((n) => n + 1);
    const r = await send();
    setPending((n) => n - 1);
    if (!r.ok) return setError(r.error);
    await queries.invalidateQueries({ queryKey: keys.all() });
    onOk?.(r.value);
  }, [queries]);
  const reload = useCallback(() => {
    setError(null);
    void queries.invalidateQueries({ queryKey: keys.all() });
  }, [queries]);
  return { error, busy: pending > 0, run, reload };
}
