// The only file that knows the router (W10). Routes are the C6 list; the shell owns every one (W13).
import { useCallback, useEffect, useRef, type MouseEvent } from "react";
import {
  createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet, redirect, useLocation, useNavigate,
  useRouter, type RouterHistory,
} from "@tanstack/react-router";
import type { Edition } from "@bstudio/contracts";
import { TopBar, WorkbenchShell } from "@bstudio/ui";
import { AboutRoute as About } from "../routes/public/About.tsx";
import { Docs } from "../routes/public/Docs.tsx";
import { ReferenceChecks } from "../routes/public/Help.tsx";
import { NotFound as NotFoundPage } from "../routes/public/NotFound.tsx";
import { HomeRoute as Home } from "../routes/projects/Home.tsx";
import { ProjectRoute as Project } from "../routes/projects/Project.tsx";
import { OpenSimulation } from "../routes/projects/OpenSimulation.tsx";
import { CompareChoice } from "../routes/projects/CompareChoice.tsx";
import { SimulationsRoute as Simulations } from "../routes/projects/Simulations.tsx";
import { SettingsRoute as Settings } from "../routes/settings/Settings.tsx";
import type { EditionModule } from "./editionRegistry.ts";
import { editionModules } from "./editions.ts";
import { EngineNotice } from "./engine.tsx";
import { RouteNotFound, RoutePending } from "./errors.tsx";
import { useCapabilities } from "./providers.tsx";
import { parseCompareRouteSearch, parseJobsSearch, parseRunRouteSearch, parseSimulationsSearch } from "./search.ts";

type Modules = ReadonlyMap<Edition, EditionModule>;

const Run = lazyRouteComponent(() => import("../routes/edition/Run.tsx"), "RunRoute");
const Compare = lazyRouteComponent(() => import("../routes/edition/Compare.tsx"), "CompareRoute");

const isEdition = (v: string): v is Edition => v === "materials" || v === "quantum";

// A run that starts or ends inside the workbench changes the address but must not move the focus.
const WORKBENCH = /^\/(materials|quantum)\/(projects\/[^/]+(\/experiments\/new)?|runs\/[^/]+)$/;

function place(pathname: string): "home" | "simulations" | "compare" | "help" | "preferences" | null {
  if (pathname === "/") return "home";
  if (/^\/(simulations$|jobs$|[^/]+\/(projects|runs|studies)\/)/.test(pathname)) return "simulations";
  if (/\/compare$/.test(pathname)) return "compare";
  if (/^\/(docs|about|[^/]+\/reference)$/.test(pathname)) return "help";
  return pathname === "/settings" ? "preferences" : null;
}

function Shell() {
  const router = useRouter();
  const { pathname } = useLocation();
  const queue = useCapabilities().data?.queue;
  const first = pathname.split("/")[1];
  const edition: Edition | null = first === "materials" || first === "quantum" ? first : null;
  const previous = useRef(pathname);

  useEffect(() => {
    if (edition) document.documentElement.dataset.edition = edition;
    else delete document.documentElement.dataset.edition;
  }, [edition]);

  useEffect(() => {
    if (previous.current === pathname) return;
    const within = WORKBENCH.test(previous.current) && WORKBENCH.test(pathname);
    previous.current = pathname;
    if (within) return;
    // The shell around every page has it.
    const main = document.querySelector("main")!;
    main.tabIndex = -1;
    main.focus();
  }, [pathname]);

  // Plain links of the shared components stay inside the app.
  const follow = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element).closest("a");
    const href = link?.getAttribute("href");
    if (!link || !href?.startsWith("/") || href.startsWith("//") || href.startsWith("/api") || link.hasAttribute("download")) return;
    e.preventDefault();
    router.history.push(href);
  };

  const here = place(pathname);
  const link = (label: string, href: string, id: ReturnType<typeof place>) => ({ label, href, current: here === id });
  const busy = queue ? queue.running + queue.queued : 0;

  return (
    <div onClick={follow}>
      <WorkbenchShell edition={edition} topBar={{ breadcrumb: null, queueState: null }}
        nav={<><TopBar
          links={[link("Home", "/", "home"), link("My simulations", "/simulations", "simulations"), link("Compare", "/compare", "compare")]}
          endLinks={[link("Help", "/docs", "help"), link("Preferences", "/settings", "preferences")]}
          running={queue && busy > 0 ? {
            text: queue.running > 0 ? `${queue.running} running` : `${queue.queued} waiting`,
            href: "/simulations?only=running",
          } : null} /><EngineNotice /></>}>
        <Outlet />
      </WorkbenchShell>
    </div>
  );
}

const NO_RUNS: string[] = [];

export function createAppRouter(modules: Modules = editionModules, history?: RouterHistory) {
  const root = createRootRoute({ component: Shell, notFoundComponent: RouteNotFound });
  const getRoot = () => root;

  const home = createRoute({
    getParentRoute: getRoot, path: "/",
    component: function HomePage() {
      const history = useRouter().history;
      // A target may carry its own search, so it goes to the history as written.
      return <Home modules={modules} onNavigate={(to) => history.push(to)} />;
    },
  });
  const simulations = createRoute({
    getParentRoute: getRoot, path: "/simulations", validateSearch: parseSimulationsSearch,
    component: function SimulationsPage() {
      const navigate = useNavigate();
      return <Simulations search={simulations.useSearch()} modules={modules}
        onSearch={(search) => void navigate({ to: ".", search, replace: true })}
        onNavigate={(to) => void navigate({ to })}
        onCompare={(edition, runs) => void navigate({ to: `/${edition}/compare`, search: { runs } as never })} />;
    },
  });
  // The former Jobs page is the Runs view of My simulations.
  const jobs = createRoute({
    getParentRoute: getRoot, path: "/jobs", validateSearch: parseJobsSearch,
    beforeLoad: ({ search }) => {
      throw redirect({ to: "/simulations", search: { view: "runs", ...search }, replace: true });
    },
  });
  const compareChoice = createRoute({
    getParentRoute: getRoot, path: "/compare",
    component: () => <CompareChoice editions={new Set(modules.keys())} />,
  });
  const plain = [
    createRoute({ getParentRoute: getRoot, path: "/settings", component: Settings }),
    createRoute({ getParentRoute: getRoot, path: "/about", component: About }),
  ];

  const help = createRoute({
    getParentRoute: getRoot, path: "/docs",
    validateSearch: (q: Record<string, unknown>): { tab?: "reference" } => (q.tab === "reference" ? { tab: "reference" } : {}),
    component: function HelpRoute() {
      return help.useSearch().tab === "reference" ? <ReferenceChecks editions={new Set(modules.keys())} /> : <Docs />;
    },
  });
  const project = createRoute({
    getParentRoute: getRoot, path: "/$edition/projects/$pid",
    validateSearch: (q: Record<string, unknown>): { view?: "history" } => (q.view === "history" ? { view: "history" } : {}),
    component: function ProjectPage() {
      const navigate = useNavigate();
      const { edition, pid } = project.useParams();
      const { view } = project.useSearch();
      const history = useRouter().history;
      const replace = useCallback((to: string) => history.replace(to), [history]);
      if (!isEdition(edition)) return <NotFoundPage />;
      // Without the edition's pages there is no workbench, and the records are all there is to show.
      if (view !== "history" && modules.has(edition)) return <OpenSimulation key={pid} edition={edition} projectId={pid} onReplace={replace} />;
      return <Project key={pid} projectId={pid} hasEditionPages={modules.has(edition)} showHistory={view === "history"} onNavigate={(to) => void navigate({ to })} />;
    },
  });
  const structure = createRoute({
    getParentRoute: getRoot, path: "/$edition/projects/$pid/structure",
    component: function StructurePage() {
      const { edition, pid } = structure.useParams();
      const Page = (isEdition(edition) ? modules.get(edition) : undefined)?.pages.structure;
      return Page ? <Page key={pid} projectId={pid} /> : <NotFoundPage />;
    },
  });
  const experiment = createRoute({
    getParentRoute: getRoot, path: "/$edition/projects/$pid/experiments/new",
    component: function ExperimentPage() {
      const { edition, pid } = experiment.useParams();
      const Page = (isEdition(edition) ? modules.get(edition) : undefined)?.pages.experiment;
      return Page ? <Page key={pid} projectId={pid} /> : <NotFoundPage />;
    },
  });
  const study = createRoute({
    getParentRoute: getRoot, path: "/$edition/studies/$sid",
    component: function StudyPage() {
      const { edition, sid } = study.useParams();
      const Page = (isEdition(edition) ? modules.get(edition) : undefined)?.pages.study;
      return Page ? <Page key={sid} studyId={sid} /> : <NotFoundPage />;
    },
  });
  const reference = createRoute({
    getParentRoute: getRoot, path: "/$edition/reference",
    component: function ReferencePage() {
      const { edition } = reference.useParams();
      const Page = (isEdition(edition) ? modules.get(edition) : undefined)?.pages.reference;
      return Page ? <Page /> : <NotFoundPage />;
    },
  });
  const run = createRoute({
    getParentRoute: getRoot, path: "/$edition/runs/$aid",
    validateSearch: (q: Record<string, unknown>) => parseRunRouteSearch(q, modules),
    component: function RunPage() {
      const navigate = useNavigate();
      const { edition, aid } = run.useParams();
      const search = run.useSearch();
      if (!isEdition(edition)) return <NotFoundPage />;
      return <Run edition={edition} attemptId={aid} view={search.view ?? "status"} module={modules.get(edition)}
        askStudy={(search as { study?: string }).study !== undefined || search.view === "scan"}
        onView={(view) => void navigate({ to: ".", search: { ...search, view }, replace: true })}
        onNavigate={(to, options) => void navigate({ to, ...options })}
        onCompare={() => void navigate({ to: `/${edition}/compare`, search: { runs: [aid] } as never })} />;
    },
  });
  const compare = createRoute({
    getParentRoute: getRoot, path: "/$edition/compare",
    validateSearch: (q: Record<string, unknown>) => parseCompareRouteSearch(q, modules),
    component: function ComparePage() {
      const navigate = useNavigate();
      const { edition } = compare.useParams();
      const search = compare.useSearch();
      if (!isEdition(edition)) return <NotFoundPage />;
      return <Compare key={edition} edition={edition} runs={search.runs ?? NO_RUNS} module={modules.get(edition)}
        onRuns={(runs) => void navigate({ to: ".", search: { ...search, runs }, replace: true })} />;
    },
  });

  return createRouter({
    routeTree: root.addChildren([home, simulations, jobs, compareChoice, help, ...plain, project, structure, experiment, study, reference, run, compare]),
    defaultPendingComponent: RoutePending,
    defaultNotFoundComponent: RouteNotFound,
    ...(history ? { history } : {}),
  });
}
