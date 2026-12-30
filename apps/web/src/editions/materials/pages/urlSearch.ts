// The edition's own URL search keys (the run and compare shells keep what parse*Extras return).
import { useNavigate, useSearch } from "@tanstack/react-router";

export function useUrlSearch(): [Record<string, unknown>, (patch: Record<string, unknown>) => void] {
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const navigate = useNavigate();
  return [search, (patch) => void navigate({ to: ".", replace: true, search: ((now: object) => ({ ...now, ...patch })) as never })];
}
