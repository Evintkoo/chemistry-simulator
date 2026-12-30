import { useRef, useState } from "react";
import type { ComparisonResponse } from "@bstudio/contracts";
import type { Api, ApiError } from "@bstudio/web-client";

export type Comparison = {
  readonly result: ComparisonResponse | null;
  readonly error: ApiError | null;
  compare(attemptIds: string[], allowModelDifference: boolean): Promise<void>;
  clear(): void;
};

export function useComparison(api: Api): Comparison {
  const [state, setState] = useState<{ result: ComparisonResponse | null; error: ApiError | null }>({ result: null, error: null });
  // Which selection a reply belongs to: `clear` and a newer `compare` make an older one stale.
  const asked = useRef(0);
  return {
    ...state,
    async compare(attemptIds, allowModelDifference) {
      const mine = ++asked.current;
      const r = await api.createComparison({ attemptIds, allowModelDifference });
      if (mine !== asked.current) return;
      setState(r.ok ? { result: r.value, error: null } : { result: null, error: r.error });
    },
    clear: () => {
      asked.current++;
      setState({ result: null, error: null });
    },
  };
}
