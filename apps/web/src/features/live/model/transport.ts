// The pause and speed a viewer asks of a live run. The pacing never changes the result.
export type Control = { readonly paused: boolean; readonly stepsPerSecond: number };
export type ControlEvent = { type: "pause" } | { type: "resume" } | { type: "speed"; stepsPerSecond: number };

/** The server's default speed of each action (spec L3). */
const DEFAULTS: Record<string, { speed: number; unit: string }> = {
  md: { speed: 600, unit: "steps per second" },
  mc: { speed: 30, unit: "sweeps per second" },
  relax: { speed: 20, unit: "steps per second" },
  scf: { speed: 1.5, unit: "iterations per second" },
};
const of = (action: string) => DEFAULTS[action] ?? DEFAULTS.md!;

export const startControl = (action: string): Control => ({ paused: false, stepsPerSecond: of(action).speed });

export function speedChoices(action: string): { value: number; label: string }[] {
  const { speed } = of(action);
  return [
    { value: speed / 4, label: "Slow" }, { value: speed, label: "Normal" }, { value: speed * 4, label: "Fast" },
    { value: 0, label: "Max" },
  ];
}

export function controlStep(control: Control, event: ControlEvent): Control {
  switch (event.type) {
    case "pause": return { ...control, paused: true };
    case "resume": return { ...control, paused: false };
    case "speed": return { ...control, stepsPerSecond: event.stepsPerSecond };
  }
}

/** The speed in the action's own steps, for a readout. */
export function speedWords(action: string, stepsPerSecond: number): string {
  return stepsPerSecond === 0 ? "Full speed" : `${stepsPerSecond} ${of(action).unit}`;
}
