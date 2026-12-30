import { thermoTable } from "../../model/thermo.ts";

export const msd = thermoTable(["lag_time", "msd"], Float64Array.from([0, 0, 0.1, 0.02, 0.2, 0.05]));
