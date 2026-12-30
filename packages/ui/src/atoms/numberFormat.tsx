import { createContext, useContext, type FC, type ReactNode } from "react";
import type { NumberFormat } from "./formatNumber.ts";

const Context = createContext<NumberFormat>("auto");

export const NumberFormatProvider: FC<{ readonly value: NumberFormat; readonly children: ReactNode }> = (p) => (
  <Context.Provider value={p.value}>{p.children}</Context.Provider>
);

export function useNumberFormat(): NumberFormat {
  return useContext(Context);
}
