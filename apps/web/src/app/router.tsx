// The only file that knows the router (W10). Routes are the C6 list; the shell owns every one (W13).
import { useEffect, useRef, type MouseEvent } from "react";
import {
  createRootRoute, createRoute, createRouter, lazyRouteComponent, notFound, Outlet, useLocation, useNavigate,
  useRouter, type RouterHistory,
} from "@tanstack/react-router";
import type { Edition } from "@bstudio/contracts";
import { ShellNav, WorkbenchShell } from "@bstudio/ui";
import { AboutRoute as About } from "../routes/public/About.tsx";
import { Docs } from "../routes/public/Docs.tsx";
import { NotFound as NotFoundPage } from "../routes/public/NotFound.tsx";
import { HomeRoute as Home } from "../routes/projects/Home.tsx";
import { ProjectRoute as Project } from "../routes/projects/Project.tsx";
import { JobsRoute as Jobs } from "../routes/jobs/Jobs.tsx";
import { SettingsRoute as Settings } from "../routes/settings/Settings.tsx";
import type { EditionModule } from "./editionRegistry.ts";
import { editionModules } from "./editions.ts";
import { RouteNotFound, RoutePending } from "./errors.tsx";
import { useCapabilities } from "./providers.tsx";
import { parseCompareRouteSearch, parseJobsSearch, parseProjectsSearch, parseRunRouteSearch } from "./search.ts";

type Modules = ReadonlyMap<Edition, EditionModule>;

const Run = lazyRouteComponent(() => import("../routes/edition/Run.tsx"), "RunRoute");
const Compare = lazyRouteComponent(() => import("../routes/edition/Compare.tsx"), "CompareRoute");

const asEdition = (v: string): Edition => {
  if (v !== "materials" && v !== "quantum") throw notFound();
  return v;
};

function Shell({ modules }: { readonly modules: Modules }) {
  const router = useRouter();
  const { pathname } = useLocation();
  const queue = useCapabilities().data?.queue;
  const first = pathname.split("/")[1];
  const edition: Edition | null = first === "materials" || first === "quantum" ? first : null;
  const module = edition ? modules.get(edition) : undefined;
  const previous = useRef(pathname);

  useEffect(() => {
    if (edition) document.documentElement.dataset.edition = edition;
    else delete document.documentElement.dataset.edition;
  }, [edition]);

  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    const main = document.querySelector("main");
    if (main) {
      main.tabIndex = -1;
      main.focus();
    }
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

  const items = [
    { label: "Start", href: "/" },
    { label: "Jobs", href: "/jobs" },
    ...(module ? [
      ...module.navItems().map(({ label, to }) => ({ label, href: to })),
      { label: "Compare runs", href: `/${module.edition}/compare` },
      { label: "Reference", href: `/${module.edition}/reference` },
    ] : []),
    { label: "Settings", href: "/settings" },
    { label: "Documentation", href: "/docs" },
    { label: "About", href: "/about" },
  ]
    // An edition may list a page the shell lists too.
    .filter((item, i, all) => all.findIndex((other) => other.href === item.href) === i)
    .map((item) => ({ ...item, current: item.href === pathname }));

  return (
    <div onClick={follow}>
      <WorkbenchShell edition={edition}
        topBar={{
          breadcrumb: module?.title ?? "B-Studio",
          queueState: queue ? `${queue.running} running, ${queue.queued} queued` : null,
        }}
        nav={<ShellNav edition={edition} items={items}
          onEditionChange={(e) => router.history.push(modules.get(e)?.navItems()[0]?.to ?? `/${e}/compare`)} />}>
        <Outlet />
      </WorkbenchShell>
    </div>
  );
}

export function createAppRouter(modules: Modules = editionModules, history?: RouterHistory) {
  const root = createRootRoute({ component: () => <Shell modules={modules} />, notFoundComponent: RouteNotFound });
  const getRoot = () => root;

  const home = createRoute({
    getParentRoute: getRoot, path: "/", validateSearch: parseProjectsSearch,
    component: function HomePage() {
      const navigate = useNavigate();
      return <Home search={home.useSearch()} modules={modules} onSearch={(search) => void navigate({ to: ".", search, replace: true })}
        onNavigate={(to) => void navigate({ to })} />;
    },
  });
  const jobs = createRoute({
    getParentRoute: getRoot, path: "/jobs", validateSearch: parseJobsSearch,
    component: function JobsPage() {
      const navigate = useNavigate();
      return <Jobs search={jobs.useSearch()} onSearch={(search) => void navigate({ to: ".", search })}
        onNavigate={(to) => void navigate({ to })} />;
    },
  });
  const plain = [
    createRoute({ getParentRoute: getRoot, path: "/settings", component: Settings }),
    createRoute({ getParentRoute: getRoot, path: "/docs", component: Docs }),
    createRoute({ getParentRoute: getRoot, path: "/about", component: About }),
  ];

  // A page that needs the edition's own components does not exist without its module.
  const needsModule = ({ params }: { params: { edition: string } }) => {
    if (!modules.has(asEdition(params.edition))) throw notFound();
  };
  const anyEdition = ({ params }: { params: { edition: string } }) => void asEdition(params.edition);

  const project = createRoute({
    getParentRoute: getRoot, path: "/$edition/projects/$pid", beforeLoad: anyEdition,
    component: function ProjectPage() {
      const navigate = useNavigate();
      const { edition, pid } = project.useParams();
      return <Project key={pid} projectId={pid} hasEditionPages={modules.has(edition as Edition)} onNavigate={(to) => void navigate({ to })} />;
    },
  });
  const structure = createRoute({
    getParentRoute: getRoot, path: "/$edition/projects/$pid/structure", beforeLoad: needsModule,
    component: function StructurePage() {
      const { edition, pid } = structure.useParams();
      const Page = modules.get(edition as Edition)?.pages.structure;
      return Page ? <Page key={pid} projectId={pid} /> : <NotFoundPage />;
    },
  });
  const experiment = createRoute({
    getParentRoute: getRoot, path: "/$edition/projects/$pid/experiments/new", beforeLoad: needsModule,
    component: function ExperimentPage() {
      const { edition, pid } = experiment.useParams();
      const Page = modules.get(edition as Edition)?.pages.experiment;
      return Page ? <Page key={pid} projectId={pid} /> : <NotFoundPage />;
    },
  });
  const study = createRoute({
    getParentRoute: getRoot, path: "/$edition/studies/$sid", beforeLoad: needsModule,
    component: function StudyPage() {
      const { edition, sid } = study.useParams();
      const Page = modules.get(edition as Edition)?.pages.study;
      return Page ? <Page key={sid} studyId={sid} /> : <NotFoundPage />;
    },
  });
  const reference = createRoute({
    getParentRoute: getRoot, path: "/$edition/reference", beforeLoad: needsModule,
    component: function ReferencePage() {
      const { edition } = reference.useParams();
      const Page = modules.get(edition as Edition)?.pages.reference;
      return Page ? <Page /> : <NotFoundPage />;
    },
  });
  const run = createRoute({
    getParentRoute: getRoot, path: "/$edition/runs/$aid", beforeLoad: anyEdition,
    validateSearch: (q: Record<string, unknown>) => parseRunRouteSearch(q, modules),
    component: function RunPage() {
      const navigate = useNavigate();
      const { edition, aid } = run.useParams();
      const search = run.useSearch();
      return <Run key={aid} edition={edition as Edition} attemptId={aid} view={search.view} module={modules.get(edition as Edition)}
        onView={(view) => void navigate({ to: ".", search: { ...search, view }, replace: true })}
        onNavigate={(to) => void navigate({ to })} />;
    },
  });
  const compare = createRoute({
    getParentRoute: getRoot, path: "/$edition/compare", beforeLoad: anyEdition,
    validateSearch: (q: Record<string, unknown>) => parseCompareRouteSearch(q, modules),
    component: function ComparePage() {
      const navigate = useNavigate();
      const { edition } = compare.useParams();
      const search = compare.useSearch();
      return <Compare key={edition} edition={edition as Edition} runs={search.runs} module={modules.get(edition as Edition)}
        onRuns={(runs) => void navigate({ to: ".", search: { ...search, runs }, replace: true })} />;
    },
  });

  return createRouter({
    routeTree: root.addChildren([home, jobs, ...plain, project, structure, experiment, study, reference, run, compare]),
    defaultPendingComponent: RoutePending,
    defaultNotFoundComponent: RouteNotFound,
    ...(history ? { history } : {}),
  });
}
