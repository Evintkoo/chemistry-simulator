import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { STOPS } from "./colormap.ts";
import { material, shownHex } from "./look.ts";
import { type ColorMode, DEFAULT_OPTIONS, StageEngine, type Surface, type ViewOptions } from "./engine.ts";
import { FlatView, type StageView } from "./flat.ts";
import { measure } from "./measure.ts";
import { type Model, toModel } from "./model.ts";
import { surfaceLevels } from "./surfaces.ts";
import type { SimulationStageProps, StageStyle } from "./types.ts";
import { useStable } from "./useStable.ts";
import { decimate } from "../viewer/decimate.ts";
import { useSurfaces } from "./useSurfaces.ts";
import "./stage.css";

const ABOUT = "Atoms have no surface or color in reality. Size and color show the element or a value; light, shadow and focus only help you see depth.";
/** More atoms than this are not all drawn, in 3D and in the flat view; selected ones always are. */
const DRAWN = 10_000;
const DRAWN_FLAT = 2_000;
const QUALITY_KEY = "bsim-stage-quality";
/** Narrower stages put the legend and the view tools behind one button; the same width is in stage.css. */
const NARROW = 600;

/** The colors of the ramp as a lit ball shows them, so that the legend matches the picture. */
const rampCss = () => `linear-gradient(to right, ${STOPS.map((stop) => shownHex(stop, material(0))).join(", ")})`;

function storedQuality(): ViewOptions["quality"] {
  const stored = localStorage.getItem(QUALITY_KEY);
  return stored === "high" || stored === "balanced" || stored === "fast" ? stored : "auto";
}

const SCALAR_NAMES = { speed: "Speed", energy: "Energy", force: "Force" } as const;
const NONE: readonly number[] = [];

const short = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3));
const rgb = (c: ArrayLike<number>, at: number) => `rgb(${[0, 1, 2].map((d) => Math.round(c[at + d]! * 255)).join(",")})`;

/** One swatch per species label, in the color a lit ball really shows. */
function species(model: Model, flat: boolean): { label: string; color: string }[] {
  const seen = new Map<string, string>();
  model.labels?.forEach((label, i) => {
    if (seen.has(label)) return;
    const c = [model.colors[3 * i]!, model.colors[3 * i + 1]!, model.colors[3 * i + 2]!] as const;
    seen.set(label, flat ? rgb(model.colors, 3 * i) : shownHex(c, { roughness: model.material[2 * i]!, metalness: model.material[2 * i + 1]! }));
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
  const result = measure(positions, picked, model.straight ? null : model.box);
  if (result === null) return "";
  return result.kind === "distance" ? `Distance ${result.value.toFixed(3)} ${model.unit}` : `Angle ${result.value.toFixed(1)}°`;
}

/** What an editor needs beyond showing a system. */
type Extra = {
  /** Draw with the 2D fallback. */
  flat?: boolean;
  /** No slow turning while nobody touches the view. */
  still?: boolean;
  /** A pick reports the picked atom alone; the owner decides what becomes of the selection. */
  pickOne?: boolean;
  /** Called after each drawn picture. */
  onRendered?: () => void;
  /** Surfaces computed by the caller, with their names for the legend. */
  surfaces?: readonly (Surface & { readonly id: string; readonly label: string })[];
};

export function SimulationStage(p: SimulationStageProps & Extra) {
  const root = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<StageView | null>(null);
  const [flat, setFlat] = useState(p.flat === true);
  const [choice, setChoice] = useState<ColorMode | null>(null);
  const [style, setStyle] = useState<StageStyle | undefined>(p.style);
  const [own, setOwn] = useState<readonly number[]>(NONE);
  const [options, setOptions] = useState<ViewOptions>(() => ({ ...DEFAULT_OPTIONS, quality: storedQuality() }));
  const change = (patch: Partial<ViewOptions>) => {
    const next = { ...options, ...patch };
    localStorage.setItem(QUALITY_KEY, next.quality);
    setOptions(next);
  };
  const readout = useRef<HTMLOutputElement>(null);
  const [menu, setMenu] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const tipId = useId();
  const low = useRef<HTMLSpanElement>(null);
  const high = useRef<HTMLSpanElement>(null);

  useEffect(() => setStyle(p.style), [p.style]);
  const data = useStable(p.data);
  // Of a very large structure only so many are drawn.
  const budget = flat ? DRAWN_FLAT : DRAWN;
  const total = data?.kind === "structure" ? data.atoms.length : 0;
  const keep = total > budget ? (p.selectedIds ?? own).join() : "";
  const model = useMemo(() => {
    if (data === null) return null;
    if (data.kind !== "structure" || data.atoms.length <= budget) return toModel(data, style);
    const ids = new Set(keep.split(",").filter(Boolean).map(Number));
    const selected = new Set(data.atoms.flatMap((a, i) => (ids.has(a.id) ? [i] : [])));
    return toModel({ ...data, atoms: Array.from(decimate(data.atoms.length, budget, selected), (i) => data.atoms[i]!) }, style);
  }, [data, style, budget, keep]);
  const [lost, setLost] = useState(false);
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

  const latest = useRef({ picked, model, onRendered: p.onRendered, still: p.still });
  latest.current = { picked, model, onRendered: p.onRendered, still: p.still };

  // Text that changes with every picture is written to the DOM directly.
  const refresh = useCallback((v: StageView) => {
    const { picked: at, model: m } = latest.current;
    // The readout is drawn with every stage, before any view exists.
    const text = m === null ? "" : describe(m, v.positions, at);
    if (readout.current!.textContent !== text) readout.current!.textContent = text;
    if (low.current !== null && high.current !== null && v.range !== null) {
      low.current.textContent = short(v.range[0]);
      high.current.textContent = short(v.range[1]);
    }
  }, []);

  useEffect(() => {
    // Effects run with the refs of the drawn stage set.
    const host = root.current!;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    host.prepend(canvas);
    let created: StageView;
    const draw = () => {
      refresh(created);
      latest.current.onRendered?.();
    };
    // app/providers.tsx logs this event as client_webgl_lost.
    const report = (code: "lost" | "unavailable") =>
      host.dispatchEvent(new CustomEvent("bstudio:webgl", { detail: { code }, bubbles: true }));
    if (flat) {
      created = new FlatView(canvas, draw);
    } else {
      try {
        created = new StageEngine(canvas, {
          onDraw: draw,
          idleOrbit: latest.current.still !== true,
          onLost: () => {
            report("lost");
            setLost(true);
            setFlat(true);
          },
        });
      } catch {
        canvas.remove();
        report("unavailable");
        setFlat(true);
        return;
      }
    }
    const size = () => {
      const { width, height } = host.getBoundingClientRect();
      created.setSize(width, height, Math.min(devicePixelRatio, 2));
      // The tools lie along the bottom; a wide stage also has the legend in the lower left corner.
      created.setInsets({ bottom: 56, side: width >= NARROW ? 200 : 0 });
    };
    size();
    const resized = new ResizeObserver(size);
    resized.observe(host);
    const seen = new IntersectionObserver((entries) => created.setVisible(entries.at(-1)!.isIntersecting));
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
    view?.setOptions(options);
  }, [view, options]);

  useEffect(() => {
    if (view !== null && model !== null) view.setModel(model, mode);
  }, [view, model, mode]);

  useEffect(() => {
    if (view === null) return;
    view.mark(picked, picked);
    refresh(view);
  }, [view, picked, model, refresh]);

  const apply = useMemo(() => (view === null || flat ? null : (s: readonly Surface[]) => view.setSurfaces(s)), [view, flat]);
  useSurfaces(options.cloud === "surfaces" ? (model?.field ?? null) : null, p.surfaces === undefined ? apply : null);

  useEffect(() => {
    if (view !== null && model !== null && p.surfaces !== undefined) view.setGivenSurfaces(p.surfaces);
  }, [view, model === null, p.surfaces]);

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
    if (p.pickOne) return pick([i]);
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
    if (e.key === "Escape" && menu) {
      e.preventDefault();
      setMenu(false);
      menuButton.current?.focus();
      return;
    }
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

  // Which size is drawn is not to be read off the picture.
  const sizeNote = flat || model === null || model.box === null ? "" : `${options.atoms === "small" ? "Atoms drawn small" : "Atoms drawn space filling"}${
    model.unit === "σ" && model.count > 0 ? ` (radius ${Number((model.radius[0]! * (options.atoms === "small" ? 1 : model.fill)).toFixed(2))} σ)` : ""}. `;

  const molecular = model !== null && (model.field !== null || model.unit === "bohr" || model.unit === "angstrom") && model.box === null;
  const swatches = model === null ? [] : species(model, flat);
  const field = flat ? null : (model?.field ?? null);
  const levels = field !== null && (options.cloud === "surfaces" || field.signed) ? surfaceLevels(field.signed, field.iso) : [];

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
          <button ref={menuButton} type="button" className="bsim-menu bsim-panel" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            View
          </button>
          <div className="bsim-views" data-open={menu || undefined}>
          <div className="bsim-legend bsim-panel" tabIndex={0} role="group" aria-label="Legend" aria-describedby={tipId}>
            <p id={tipId} role="tooltip" className="bsim-tip">{sizeNote}{ABOUT}</p>
            {mode === "scalar" && model.scalarName !== null ? (
              <figure aria-label={`Color shows ${SCALAR_NAMES[model.scalarName].toLowerCase()}`}>
                <figcaption>{SCALAR_NAMES[model.scalarName]}</figcaption>
                <div className="bsim-ramp" style={{ background: rampCss() }} />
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
            {field !== null && !field.signed && options.cloud === "cloud" && (
              <figure aria-label="Electron density, denser is brighter and more solid">
                <figcaption>Electron density</figcaption>
                <div className="bsim-ramp" style={{ background: "linear-gradient(to right, rgb(20 40 90 / 0.5), #3f74d8, #4cc6c4, #e4ded4)" }} />
                <div className="bsim-range num">
                  <span>0.02</span>
                  <span>0.15</span>
                  <span>1 per bohr³</span>
                </div>
              </figure>
            )}
            {!flat && p.surfaces !== undefined && p.surfaces.length > 0 && (
              <ul aria-label="Surface colors">
                {p.surfaces.map((s) => (
                  <li key={s.id}>
                    <span className="bsim-dot" style={{ background: s.color }} />
                    {s.label}
                  </li>
                ))}
              </ul>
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
            {molecular && data?.kind !== "structure" && (
              <button type="button" aria-pressed={(style ?? "ball") === "ball"} onClick={() => setStyle((style ?? "ball") === "ball" ? "sphere" : "ball")}>
                Bonds
              </button>
            )}
            {!flat && (
              <details className="bsim-options">
                <summary>Options</summary>
                <div className="bsim-panel">
                  {model.field !== null && (
                    <label>
                      <span>Electron cloud as</span>
                      <select value={options.cloud} onChange={(e) => change({ cloud: e.target.value as ViewOptions["cloud"] })}>
                        <option value="cloud">Cloud</option>
                        <option value="surfaces">Surfaces</option>
                      </select>
                    </label>
                  )}
                  {model.box !== null && (
                    <label>
                      <span>Atom size</span>
                      <select value={options.atoms} onChange={(e) => change({ atoms: e.target.value as ViewOptions["atoms"] })}>
                        <option value="filled">Space filling</option>
                        <option value="small">Small, to look inside</option>
                      </select>
                    </label>
                  )}
                  <label>
                    <span>Quality</span>
                    <select value={options.quality} onChange={(e) => change({ quality: e.target.value as ViewOptions["quality"] })}>
                      <option value="auto">Automatic</option>
                      <option value="high">High</option>
                      <option value="balanced">Balanced</option>
                      <option value="fast">Fast</option>
                    </select>
                  </label>
                  {(molecular || model.box !== null) && (
                    <label>
                      <input type="checkbox" checked={options.floor} onChange={(e) => change({ floor: e.target.checked })} />
                      <span>Floor</span>
                    </label>
                  )}
                  {model.box !== null && (
                    <label>
                      <input type="checkbox" checked={options.trails} onChange={(e) => change({ trails: e.target.checked })} />
                      <span>Motion trails</span>
                    </label>
                  )}
                  <p>{sizeNote}{ABOUT}</p>
                </div>
              </details>
            )}
            <button type="button" onClick={() => view?.fit()}>Reset view</button>
            <button type="button" onClick={fullScreen}>Full screen</button>
          </div>
          </div>
        </>
      )}
      <span className="bsim-hidden">{sizeNote}{ABOUT}</span>
      {total > budget && <p role="status" className="bsim-limit bsim-panel">{`${budget.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} shown`}</p>}
      {flat && (
        <p className="bsim-note bsim-panel">
          {lost ? "The 3D view stopped working." : "3D view is not available in this browser."} Showing a flat view.
          {lost && <button type="button" onClick={() => { setLost(false); setFlat(false); }}>Retry 3D</button>}
        </p>
      )}
    </div>
  );
}
