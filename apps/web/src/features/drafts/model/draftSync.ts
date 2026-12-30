// Server autosave of the one draft document per project (D22, FR-16). `draftSyncStep` decides; `createDraftSync`
// only executes. Nothing is written to browser storage.
import type { ProjectDraft, PutDraftRequest } from "@bstudio/contracts";
import type { Api } from "@bstudio/web-client";

export const AUTOSAVE_MS = 2000;

export type SyncStatus = "saved" | "unsaved" | "saving" | "conflict" | "failed";
// `server` is the last draft the server returned; null until the first load.
export type SyncState = { status: SyncStatus; rowVersion: number; structure: object | null; recipe: object | null; dirty: boolean; server: ProjectDraft | null };
export type Section = "structure" | "recipe";
export type SyncEvent =
  | { type: "edit"; section: Section; value: object | null }
  | { type: "timer" | "flush" | "online" | "error" | "useServer" | "keepMine" | "rejected" }
  | { type: "ok"; draft: ProjectDraft }
  | { type: "conflict"; server: ProjectDraft }
  | { type: "loaded"; draft: ProjectDraft; edited: ReadonlySet<Section> };
export type SyncEffect = { type: "schedule"; ms: number } | { type: "cancel" } | { type: "put"; body: PutDraftRequest; rowVersion: number } | { type: "get" };
export type SyncStep = { state: SyncState; effects: SyncEffect[] };

export const initialSync: SyncState = { status: "saved", rowVersion: 0, structure: null, recipe: null, dirty: false, server: null };

type Stored = PutDraftRequest["structure"];
const stay = (state: SyncState): SyncStep => ({ state, effects: [] });

/** Equal as JSON values: the database does not keep the order of keys. */
const ordered = (value: unknown) => JSON.stringify(value, (_, v: unknown) =>
  (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
const same = (a: unknown, b: unknown) => ordered(a) === ordered(b);

function put(s: SyncState, rowVersion: number): SyncStep {
  const body: PutDraftRequest = { structure: s.structure as Stored, recipe: s.recipe as Stored };
  return { state: { ...s, status: "saving", dirty: false, rowVersion }, effects: [{ type: "put", body, rowVersion }] };
}

export function draftSyncStep(s: SyncState, e: SyncEvent): SyncStep {
  switch (e.type) {
    case "edit": {
      const state = { ...s, [e.section]: e.value, dirty: true };
      // In conflict nothing is sent; while a put is in flight the next one waits for its reply.
      if (s.status === "conflict" || s.status === "saving") return stay(state);
      return { state: { ...state, status: "unsaved" }, effects: [{ type: "cancel" }, { type: "schedule", ms: AUTOSAVE_MS }] };
    }
    case "timer":
      return s.status === "unsaved" ? put(s, s.rowVersion) : stay(s);
    case "flush": {
      if (s.status === "failed") return put(s, s.rowVersion);
      if (s.status !== "unsaved") return stay(s);
      const step = put(s, s.rowVersion);
      return { state: step.state, effects: [{ type: "cancel" }, ...step.effects] };
    }
    case "online":
      return s.status === "failed" ? put(s, s.rowVersion) : stay(s);
    case "error":
      return s.status === "saving" ? stay({ ...s, status: "failed", dirty: true }) : stay(s);
    case "rejected":
      return s.status === "saving" ? { state: { ...s, dirty: true }, effects: [{ type: "get" }] } : stay(s);
    case "ok": {
      if (s.status !== "saving") return stay(s);
      const state = { ...s, rowVersion: e.draft.rowVersion, server: e.draft };
      if (!s.dirty) return stay({ ...state, status: "saved" });
      return { state: { ...state, status: "unsaved" }, effects: [{ type: "schedule", ms: AUTOSAVE_MS }] };
    }
    case "conflict": {
      // A section this tab did not change takes the other side's, so that "keep mine" reverts nothing of theirs.
      const mine = (k: Section) => !same(s[k], s.server?.[k] ?? null);
      const structure = mine("structure") ? s.structure : e.server.structure;
      const recipe = mine("recipe") ? s.recipe : e.server.recipe;
      return { state: { ...s, status: "conflict", structure, recipe, server: e.server, dirty: true }, effects: [{ type: "cancel" }] };
    }
    case "useServer": {
      if (s.status !== "conflict" || !s.server) return stay(s);
      const { rowVersion, structure, recipe } = s.server;
      return { state: { ...s, status: "saved", rowVersion, structure, recipe, dirty: false }, effects: [{ type: "cancel" }] };
    }
    case "keepMine":
      return s.status === "conflict" && s.server ? put(s, s.server.rowVersion) : stay(s);
    case "loaded": {
      if (s.status === "saving" || s.status === "conflict") return stay(s);
      const state = {
        ...s, rowVersion: e.draft.rowVersion, server: e.draft,
        structure: e.edited.has("structure") ? s.structure : e.draft.structure,
        recipe: e.edited.has("recipe") ? s.recipe : e.draft.recipe,
      };
      // An edit made before the load must not overwrite a section the server already holds.
      const clash = [...e.edited].some((k) => e.draft[k] !== null && JSON.stringify(e.draft[k]) !== JSON.stringify(s[k]));
      return clash ? { state: { ...state, status: "conflict" }, effects: [{ type: "cancel" }] } : stay(state);
    }
  }
}

export type Sections = { structure: object; recipe: object };
type StoredSection = { baseRevisionId: string | null; value: object };

// A section based on an older revision is offered, never applied.
export function loadDraft(d: ProjectDraft, latest: { structure: string | null; recipe: string | null }): { apply: Partial<Sections>; offer: Partial<Sections> } {
  const apply: Partial<Sections> = {};
  const offer: Partial<Sections> = {};
  for (const key of ["structure", "recipe"] as const) {
    const section = d[key] as StoredSection | null;
    if (!section) continue;
    (section.baseRevisionId === latest[key] ? apply : offer)[key] = section.value;
  }
  return { apply, offer };
}

export function hasUnsent(s: SyncState): boolean {
  return s.status !== "saved";
}

export type SyncTimers = { set(fn: () => void, ms: number): number; clear(id: number): void };
export type DraftSync = { edit(section: Section, value: object | null): void; flush(): void;
  /** Sends what is unsent and resolves once nothing is on its way. */
  settled(): Promise<SyncStatus>; useServer(): void; keepMine(): void; close(): void };

export function createDraftSync(o: { api: Api; projectId: string; target: EventTarget; timers: SyncTimers; onState(s: SyncState): void }): DraftSync {
  let state = initialSync;
  let timer: number | null = null;
  let closed = false;
  let failure: "conflict" | "failed" | null = null;
  const edited = new Set<Section>();
  const waiting: ((status: SyncStatus) => void)[] = [];
  const onItsWay = () => state.status === "saving" || state.status === "unsaved";

  function dispatch(e: SyncEvent): void {
    const step = draftSyncStep(state, e);
    if (step.state === state && step.effects.length === 0) return;
    state = step.state;
    // Logged on each change to or from a failure, not on the saving states in between.
    if ((state.status === "conflict" || state.status === "failed") && state.status !== failure) {
      failure = state.status;
      o.api.log.info("client_draft_state", { status: failure });
    } else if (state.status === "saved" && failure !== null) {
      failure = null;
      o.api.log.info("client_draft_state", { status: "saved" });
    }
    step.effects.forEach(run);
    if (!closed) o.onState(state);
    if (waiting.length === 0) return;
    // An edit made while a put was in flight is sent at once, not after the autosave delay.
    if (state.status === "unsaved") dispatch({ type: "flush" });
    else if (!onItsWay()) waiting.splice(0).forEach((done) => done(state.status));
  }

  function cancelTimer(): void {
    if (timer !== null) o.timers.clear(timer);
    timer = null;
  }

  async function send(body: PutDraftRequest, rowVersion: number): Promise<void> {
    const r = await o.api.putDraft(o.projectId, body, { ifMatch: rowVersion });
    if (r.ok) dispatch({ type: "ok", draft: r.value });
    else dispatch({ type: r.error.code === "conflict" ? "rejected" : "error" });
  }

  async function fetchServer(): Promise<void> {
    const r = await o.api.getDraft(o.projectId);
    dispatch(r.ok ? { type: "conflict", server: r.value } : { type: "error" });
  }

  async function load(): Promise<void> {
    const r = await o.api.getDraft(o.projectId);
    // A failed load leaves rowVersion 0: a later put is then refused if the server holds a draft.
    if (r.ok) dispatch({ type: "loaded", draft: r.value, edited });
  }

  function run(effect: SyncEffect): void {
    switch (effect.type) {
      case "schedule":
        cancelTimer();
        // After close there is nobody to flush later, so send at once.
        if (closed) dispatch({ type: "flush" });
        else timer = o.timers.set(() => { timer = null; dispatch({ type: "timer" }); }, effect.ms);
        break;
      case "cancel": cancelTimer(); break;
      case "put": void send(effect.body, effect.rowVersion); break;
      case "get": void fetchServer(); break;
    }
  }

  const beforeUnload = (e: Event) => { if (hasUnsent(state)) e.preventDefault(); };
  const online = () => {
    if (state.server === null) void load();
    dispatch({ type: "online" });
  };
  o.target.addEventListener("beforeunload", beforeUnload);
  o.target.addEventListener("online", online);
  void load();

  return {
    edit(section, value) { edited.add(section); dispatch({ type: "edit", section, value }); },
    flush() { dispatch({ type: "flush" }); },
    settled() {
      if (state.status === "unsaved") dispatch({ type: "flush" });
      return onItsWay() ? new Promise((done) => waiting.push(done)) : Promise.resolve(state.status);
    },
    useServer() { dispatch({ type: "useServer" }); },
    keepMine() { dispatch({ type: "keepMine" }); },
    close() {
      closed = true;
      // Leaving the editor inside the app must not drop the last edit.
      dispatch({ type: "flush" });
      cancelTimer();
      o.target.removeEventListener("beforeunload", beforeUnload);
      o.target.removeEventListener("online", online);
    },
  };
}
