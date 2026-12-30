import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { gradientCss } from "./colormap.ts";
import { type ColorMode, StageEngine, type Surface } from "./engine.ts";
import { FlatView, type StageView } from "./flat.ts";
import { measure } from "./measure.ts";
import { type Model, toModel } from "./model.ts";
import { surfaceLevels } from "./surfaces.ts";
import type { SimulationStageProps, StageStyle } from "./types.ts";
import { useStable } from "./useStable.ts";
import { useSurfaces } from "./useSurfaces.ts";
import "./stage.css";

const SCALAR_NAMES = { speed: "Speed", energy: "Energy", force: "Force" } as const;
const NONE: readonly number[] = [];

const short = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3));
const rgb = (c: ArrayLike<number>, at: number) => `rgb(${[0, 1, 2].map((d) => Math.round(c[at + d]! * 255)).join(",")})`;

/** One swatch per species label. */
function species(model: Model): { label: string; color: string }[] {
  const seen = new Map<string, string>();
  model.labels?.forEach((label, i) => {
    if (!seen.has(label)) seen.set(label, rgb(model.colors, 3 * i));
  });
  return [...seen].map(([label, color]) => ({ label, color }));
}

/** What the readout says about the picked atoms (indices). */
function describe(model: Model, positions: ArrayLike<number>, picked: readonly number[]): string {
  if (picked.length === 0) return "";
  if (picked.length === 1) {
    const i = picked[0]!;
    const parts = [`Atom ${model.ids?.[i] ?? i}`];
    if (model.labels !== null) parts.push(model.labels[i]!);
    if (model.scalar !== null && model.scalarName !== null) parts.push(`${SCALAR_NAMES[model.scalarName].toLowerCase()} ${short(model.scalar[i]!)}`);
    parts.push(`at ${[0, 1, 2].map((d) => positions[3 * i + d]!.toFixed(2)).join(", ")} ${model.unit}`);
    return parts.join(" · ");
  }
  const result = measure(positions, picked, model.box);
  if (result === null) return "";
  return result.kind === "distance" ? `Distance ${result.value.toFixed(3)} ${model.unit}` : `Angle ${result.value.toFixed(1)}°`;
}

export function SimulationStage(p: SimulationStageProps & { flat?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<StageView | null>(null);
  const [flat, setFlat] = useState(p.flat === true);
  const [choice, setChoice] = useState<ColorMode | null>(null);
  const [style, setStyle] = useState<StageStyle | undefined>(p.style);
  const [own, setOwn] = useState<readonly number[]>(NONE);
  const readout = useRef<HTMLOutputElement>(null);
  const low = useRef<HTMLSpanElement>(null);
  const high = useRef<HTMLSpanElement>(null);

  useEffect(() => setStyle(p.style), [p.style]);
  const data = useStable(p.data);
  const model = useMemo(() => (data === null ? null : toModel(data, style)), [data, style]);
  const wanted: ColorMode = p.colorBy === undefined
    ? (model?.scalar ? "scalar" : "species")
    : p.colorBy !== "species" && p.colorBy === model?.scalarName ? "scalar" : "species";
  const mode = choice ?? wanted;

  // Picked atoms, as indices. A controlled stage is given ids.
  const picked = useMemo(() => {
    const ids = p.selectedIds ?? own;
    if (model === null) return NONE;
    const index = model.ids === null ? (id: number) => id : (id: number) => model.ids!.indexOf(id);
    return ids.map(index).filter((i) => i >= 0 && i < model.count);
  }, [p.selectedIds, own, model]);

  const latest = useRef({ picked, model });
  latest.current = { picked, model };

  // Text that changes with every picture is written to the DOM directly.
  const refresh = useCallback((v: StageView) => {
    const { picked: at, model: m } = latest.current;
    if (readout.current !== null) {
      const text = m === null ? "" : describe(m, v.positions, at);
      if (readout.current.textContent !== text) readout.current.textContent = text;
    }
    if (low.current !== null && high.current !== null && v.range !== null) {
      low.current.textContent = short(v.range[0]);
      high.current.textContent = short(v.range[1]);
    }
  }, []);

  useEffect(() => {
    const host = root.current;
    if (host === null) return;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    host.prepend(canvas);
    let created: StageView;
    const draw = () => refresh(created);
    if (flat) {
      created = new FlatView(canvas, draw);
    } else {
      try {
        created = new StageEngine(canvas, { onDraw: draw, onLost: () => setFlat(true) });
      } catch {
        canvas.remove();
        setFlat(true);
        return;
      }
    }
    const size = () => {
      const { width, height } = host.getBoundingClientRect();
      // Large systems and large screens trade some sharpness for frame rate.
      const cap = width * height > 900_000 || (latest.current.model?.count ?? 0) > 5000 ? 1.5 : 2;
      created.setSize(width, height, Math.min(devicePixelRatio, cap));
    };
    size();
    const resized = new ResizeObserver(size);
    resized.observe(host);
    const seen = new IntersectionObserver((entries) => created.setVisible(entries.at(-1)?.isIntersecting ?? true));
    seen.observe(host);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      created.dolly(Math.exp(e.deltaY * 0.0015));
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    setView(created);
    return () => {
      resized.disconnect();
      seen.disconnect();
      created.dispose();
      canvas.remove();
      setView(null);
    };
  }, [flat, refresh]);

  useEffect(() => {
    if (view !== null && model !== null) view.setModel(model, mode);
  }, [view, model, mode]);

  useEffect(() => {
    if (view === null) return;
    view.mark(picked, picked);
    refresh(view);
  }, [view, picked, model, refresh]);

  const apply = useMemo(() => (view === null || flat ? null : (s: readonly Surface[]) => view.setSurfaces(s)), [view, flat]);
  useSurfaces(model?.field ?? null, apply);

  const captureRef = p.captureRef;
  useEffect(() => {
    if (captureRef === undefined || view === null || model === null) return;
    captureRef.current = () => view.capture();
    return () => {
      captureRef.current = null;
    };
  }, [captureRef, view, model === null]);

  const pick = (indices: readonly number[]) => {
    const ids = indices.map((i) => model?.ids?.[i] ?? i);
    setOwn(ids);
    p.onSelect?.(ids);
  };
  const toggle = (i: number) => {
    if (i < 0) return pick(NONE);
    pick(picked.includes(i) ? picked.filter((x) => x !== i) : [...picked.slice(-2), i]);
  };

  // Drag turns, shift- or right-drag moves, two fingers zoom, a tap picks.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const travel = useRef(0);
  const down = (e: PointerEvent) => {
    if (view === null || e.target !== view.canvas) return;
    view.canvas.setPointerCapture(e.pointerId);
    if (pointers.current.size === 0) travel.current = 0;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    root.current?.focus({ preventScroll: true });
  };
  const move = (e: PointerEvent) => {
    const before = pointers.current.get(e.pointerId);
    if (view === null || before === undefined) return;
    const dx = e.clientX - before.x;
    const dy = e.clientY - before.y;
    travel.current += Math.abs(dx) + Math.abs(dy);
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (other !== undefined) {
      const was = Math.hypot(before.x - other.x, before.y - other.y);
      const is = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (is > 0) view.dolly(was / is);
    } else if (e.shiftKey || (e.buttons & 6) !== 0) {
      view.slide(dx, dy);
    } else {
      view.orbit(-dx * 0.008, dy * 0.008);
    }
  };
  const up = (e: PointerEvent) => {
    if (view === null || !pointers.current.delete(e.pointerId)) return;
    if (pointers.current.size > 0 || travel.current > 4 || e.button !== 0) return;
    const box = view.canvas.getBoundingClientRect();
    toggle(view.pick(e.clientX - box.left, e.clientY - box.top));
  };

  const fullScreen = () => {
    if (document.fullscreenElement === root.current) void document.exitFullscreen();
    else void root.current?.requestFullscreen();
  };
  const step = (direction: 1 | -1) => {
    if (model === null || model.count === 0) return;
    const at = picked.at(-1);
    const next = at === undefined ? (direction === 1 ? 0 : model.count - 1) : (at + direction + model.count) % model.count;
    pick([next]);
  };
  const keyDown = (e: KeyboardEvent) => {
    if (view === null || e.ctrlKey || e.metaKey || e.altKey || e.target !== root.current) return;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => view.orbit(-0.15, 0),
      ArrowRight: () => view.orbit(0.15, 0),
      ArrowUp: () => view.orbit(0, 0.15),
      ArrowDown: () => view.orbit(0, -0.15),
      "+": () => view.dolly(1 / 1.15),
      "=": () => view.dolly(1 / 1.15),
      "-": () => view.dolly(1.15),
      "0": () => view.fit(),
      "]": () => step(1),
      "[": () => step(-1),
      Escape: () => pick(NONE),
      f: fullScreen,
    };
    const action = keys[e.key];
    if (action === undefined) return;
    e.preventDefault();
    action();
  };

  const molecular = model !== null && (model.field !== null || model.unit === "bohr" || model.unit === "angstrom") && model.box === null;
  const swatches = model === null ? [] : species(model);
  const levels = model?.field && !flat ? surfaceLevels(model.field.signed, model.field.iso) : [];

  return (
    <div
      ref={root}
      className="bsim-stage"
      role="group"
      aria-label={`${p.label}. Arrow keys turn, plus and minus zoom, brackets choose an atom, F fills the screen.`}
      tabIndex={0}
      style={{ height: p.height ?? "100%" }}
      onKeyDown={keyDown}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
      onContextMenu={(e) => e.preventDefault()}
      data-flat={flat || undefined}
    >
      {p.data === null && <p className="bsim-empty">{p.empty ?? "Nothing to show yet."}</p>}
      {p.overlay !== undefined && <div className="bsim-overlay">{p.overlay}</div>}
      <output ref={readout} className="bsim-readout bsim-panel" aria-live="polite" />
      {model !== null && (
        <>
          <div className="bsim-legend bsim-panel">
            {mode === "scalar" && model.scalarName !== null ? (
              <figure aria-label={`Color shows ${SCALAR_NAMES[model.scalarName].toLowerCase()}`}>
                <figcaption>{SCALAR_NAMES[model.scalarName]}</figcaption>
                <div className="bsim-ramp" style={{ background: gradientCss() }} />
                <div className="bsim-range num">
                  <span ref={low} />
                  <span ref={high} />
                </div>
              </figure>
            ) : (
              swatches.length > 0 && (
                <ul>
                  {swatches.map((s) => (
                    <li key={s.label}>
                      <span className="bsim-dot" style={{ background: s.color }} />
                      {s.label}
                    </li>
                  ))}
                </ul>
              )
            )}
            {levels.length > 0 && (
              <ul aria-label="Surfaces">
                {levels.map((level) => (
                  <li key={level.label}>
                    <span className="bsim-dot" style={{ background: level.color }} />
                    {level.label}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="bsim-tools bsim-panel" role="toolbar" aria-label="View">
            {model.scalarName !== null && (
              <label>
                <span>Color</span>
                <select value={mode} onChange={(e) => setChoice(e.target.value as ColorMode)}>
                  <option value="scalar">{SCALAR_NAMES[model.scalarName]}</option>
                  <option value="species">Species</option>
                </select>
              </label>
            )}
            {molecular && (
              <button type="button" aria-pressed={(style ?? "ball") === "ball"} onClick={() => setStyle((style ?? "ball") === "ball" ? "sphere" : "ball")}>
                Bonds
              </button>
            )}
            <button type="button" onClick={() => view?.fit()}>Reset view</button>
            <button type="button" onClick={fullScreen}>Full screen</button>
          </div>
        </>
      )}
      {flat && <p className="bsim-note bsim-panel">3D graphics are not available, showing a flat view.</p>}
    </div>
  );
}
