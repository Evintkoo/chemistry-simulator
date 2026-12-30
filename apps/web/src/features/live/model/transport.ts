// The pause and speed a viewer asks of a live run. The pacing never changes the result.
export type Control = { readonly paused: boolean; readonly stepsPerSecond: number };
export type ControlEvent = { type: "pause" } | { type: "resume" } | { type: "speed"; stepsPerSecond: number };

/** The server's default speed of each action (spec L3). */
const DEFAULTS: Record<string, { speed: number; unit: string }> = {
  md: { speed: 600, unit: "steps/s" },
  mc: { speed: 30, unit: "sweeps/s" },
  relax: { speed: 20, unit: "steps/s" },
  scf: { speed: 1.5, unit: "iterations/s" },
};
const of = (action: string) => DEFAULTS[action] ?? DEFAULTS.md!;

export const startControl = (action: string): Control => ({ paused: false, stepsPerSecond: of(action).speed });

export function speedChoices(action: string): { value: number; label: string }[] {
  const { speed, unit } = of(action);
  return [
    ...[speed / 4, speed, speed * 4].map((value) => ({ value, label: `${value} ${unit}` })),
    { value: 0, label: "Full speed" },
  ];
}

export function controlStep(control: Control, event: ControlEvent): Control {
  switch (event.type) {
    case "pause": return { ...control, paused: true };
    case "resume": return { ...control, paused: false };
    case "speed": return { ...control, stepsPerSecond: event.stepsPerSecond };
  }
}
