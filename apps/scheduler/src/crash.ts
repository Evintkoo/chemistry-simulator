/** Named points at which a test may stop or disturb the scheduler. `main.ts` passes a no-op. */
export const CRASH_POINTS = ["C01", "C02", "C03", "C04", "C05", "C06", "C07"] as const;
export type CrashPoint = typeof CRASH_POINTS[number];
export type Checkpoint = (p: CrashPoint) => void;
