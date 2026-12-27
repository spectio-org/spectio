import {
  type RouterHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useNavigate,
  useParams,
  useRouterState,
  useSearch,
} from "@tanstack/react-router";
import { useMemo } from "react";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { type WorkRoot, getExecutionProfile, listComputes, listGates } from "./api";
import { AboutPage } from "./about/AboutPage";
import { AuditPage } from "./admin/AuditPage";
import { GroupsPage } from "./admin/GroupsPage";
import { HealthPage } from "./admin/HealthPage";
import { UsersPage } from "./admin/UsersPage";
import { CatalogEntryPage, CatalogPage, useToList } from "./catalog/CatalogPage";
import { PipelinePage, pipelineSearch } from "./catalog/PipelinePage";
import { ComputeDetailPage } from "./compute/ComputeDetail";
import { ComputePage, NewComputePage, computeSearch } from "./compute/ComputePage";
import { fromSearch, listSearch } from "./compute/Managed";
import { detailSearch } from "./compute/search";
import { ProfileItemPage } from "./compute/ProfilesPage";
import { HomePage } from "./home/HomePage";
import { LaunchWizard } from "./launch/wizard/LaunchWizard";
import { type StepId, parseStep } from "./launch/wizard/steps";
import { AccountPage } from "./profile/ProfilePage";
import { useRecentRuns } from "./launch/TryPipelines";
import { GatePage } from "./review/GatePage";
import { ReviewPage, reviewSearch } from "./review/ReviewPage";
import { FilePreview } from "./runs/FilePreview";
import { ReportViewer, reportSearch } from "./runs/ReportViewer";
import { ResultsBrowser, resultsSearch } from "./runs/ResultsBrowser";
import { PerformancePage } from "./performance/PerformancePage";
import { performanceSearch } from "./performance/across";
import { NotFound, RUN_ID, RunDetailPage, runSearch } from "./runs/RunDetailPage";
import { RunsPage, runsSearch } from "./runs/RunsPage";
import { AppShell } from "./shell/AppShell";
import { ErrorPanel } from "./shell/States";

// The four routes of 0.0.1 (mvp-0.0.1 §1) in the Paper shell (G4): home, the runs list and the
// run detail (P1 Task 20), and the launch form (Task 19); and the report viewer (Task 31) and the
// results browser (Task 32), and the preview of one results file (FU-P3-85c); the same two on a
// Nextflow attempt's work directory (FU-P3-85e), which need `task` and `attempt`; and the
// Compute and Profiles lists and forms (FU-P3-86f, #408); the Catalog list and form (FU-P3-87d); Profile (FU-P3-112).

/** What a link can ask of Launch. `/launch/<step>?location=<pipeline>&revision=<rev>`: open on that
 * pipeline (Home's pipeline links); `pipeline=<entry name>`: a catalog entry; `from=<run ID>`: Copy to a
 * new launch, prefilled from that run. `rev` is the short form of `revision`. */
export interface LaunchSearch {
  location?: string;
  revision?: string;
  pipeline?: string;
  from?: string;
  /** next-wave T4: Resume with changes, prefilled from that failed or cancelled run. */
  resume?: string;
}

const ENTRY_NAME = /^[a-z][a-z0-9-]{0,31}$/;

export function launchSearch(search: Record<string, unknown>): LaunchSearch {
  if (typeof search.from === "string" && RUN_ID.test(search.from)) return { from: search.from };
  if (typeof search.resume === "string" && RUN_ID.test(search.resume)) return { resume: search.resume };
  const text = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);
  const revision = text(search.revision) ?? text(search.rev);
  if (typeof search.pipeline === "string" && ENTRY_NAME.test(search.pipeline)) return { pipeline: search.pipeline };
  const location = text(search.location);
  return location ? { location, ...(revision ? { revision } : {}) } : {};
}

/** The step a link without a step lands on: Inputs when the link says what to launch and it can be
 * loaded at once (a run to copy, a catalog entry, a directory, a repository with its revision); else
 * Pipeline. */
export function launchLanding(search: LaunchSearch): StepId {
  if (search.from || search.resume || search.pipeline) return "inputs";
  const { location = "", revision } = search;
  return location.startsWith("/") || (location && revision) ? "inputs" : "pipeline";
}

function LaunchRoute() {
  const navigate = useNavigate();
  const { step } = useParams({ from: "/launch/$step" });
  // the root route passes unknown keys through: the search is read through launchSearch again
  const search = launchSearch(useSearch({ from: "/launch/$step" }));
  const recent = useRecentRuns();
  return (
    <LaunchWizard
      key={search.from ?? search.resume ?? ""}
      onLaunched={(id) => navigate({ to: "/runs/$id", params: { id } })}
      recent={recent}
      start={search}
      step={parseStep(step) ?? "pipeline"}
      onStep={(next) => navigate({ to: "/launch/$step", params: { step: next }, search: (prev) => prev })}
      onClear={() => navigate({ to: "/launch/$step", params: { step: "pipeline" }, search: {} })}
      onCancel={() => navigate({ to: "/" })}
    />
  );
}

function RunRoute() {
  const { id } = useParams({ from: "/runs/$id" });
  // A malformed id (/runs/%E0) reaches the page as it is; the page shows its not-found state.
  return <RunDetailPage key={id} id={id} />;
}

function GateRoute() {
  const { id } = useParams({ from: "/review/$id" });
  return <GatePage key={id} id={id} />;
}

function ReportRoute() {
  const { id } = useParams({ from: "/runs/$id/report" });
  const search = reportSearch(useSearch({ from: "/runs/$id/report" }));
  return <ReportViewer key={id} id={id} {...search} />;
}

function ResultsRoute() {
  const { id } = useParams({ from: "/runs/$id/results" });
  const search = resultsSearch(useSearch({ from: "/runs/$id/results" }));
  return <ResultsBrowser key={id} id={id} search={search} />;
}

function FileRoute() {
  const { id } = useParams({ from: "/runs/$id/results/file" });
  const search = resultsSearch(useSearch({ from: "/runs/$id/results/file" }));
  return <FilePreview key={`${id}:${search.path ?? ""}`} id={id} search={search} />;
}

/** The work directory of a page's `task` and `attempt`, one object while they stay the same (the
 * viewers' reads depend on it); null without both. */
function useWork({ task, attempt }: { task?: string; attempt?: number }): WorkRoot | null {
  return useMemo(() => (task && attempt ? { task, attempt } : null), [task, attempt]);
}

function WorkdirRoute() {
  const { id } = useParams({ from: "/runs/$id/workdir" });
  const search = resultsSearch(useSearch({ from: "/runs/$id/workdir" }));
  const work = useWork(search);
  if (!work) return <NotFound run={false} />;
  return <ResultsBrowser key={`${id}:${work.task}:${work.attempt}`} id={id} search={search} work={work} />;
}

function WorkdirFileRoute() {
  const { id } = useParams({ from: "/runs/$id/workdir/file" });
  const search = resultsSearch(useSearch({ from: "/runs/$id/workdir/file" }));
  const work = useWork(search);
  if (!work) return <NotFound run={false} />;
  return <FilePreview key={`${id}:${work.task}:${work.attempt}:${search.path ?? ""}`} id={id} search={search} work={work} />;
}

/** `/compute/new?from=<name>`: the form of a new compute, prefilled from that one (Duplicate). */
function NewComputeRoute() {
  const { from } = fromSearch(useSearch({ from: "/compute/new" }));
  return <NewComputePage key={from ?? ""} from={from} />;
}

function ComputeRoute() {
  const { name } = useParams({ from: "/compute/$name" });
  return <ComputeDetailPage key={name} name={name} />;
}

/** `/compute/<compute>/profiles/new?from=<name>`: a profile is always on a compute. */
function NewProfileRoute() {
  const { name } = useParams({ from: "/compute/$name/profiles/new" });
  const { from } = fromSearch(useSearch({ from: "/compute/$name/profiles/new" }));
  return <ProfileItemPage key={`${name}:${from ?? ""}`} compute={name} name={null} from={from} />;
}

function ProfileRoute() {
  const { name, profile } = useParams({ from: "/compute/$name/profiles/$profile" });
  return <ProfileItemPage key={`${name}:${profile}`} compute={name} name={profile} />;
}

/** `/catalog/new`, and `?from=<name>` to duplicate an entry. */
function CatalogNewRoute() {
  const { from } = useSearch({ from: "/catalog/new" });
  return <CatalogEntryPage key={from ?? ""} name={null} from={from} />;
}

/** `/catalog/<name>`: the pipeline's page, on the tab `?tab=` names. */
function PipelineRoute() {
  const { name } = useParams({ from: "/catalog/$name" });
  const { tab } = useSearch({ from: "/catalog/$name" });
  const navigate = useNavigate();
  const toList = useToList();
  return (
    <PipelinePage
      key={name}
      name={name}
      tab={tab ?? "overview"}
      onTab={(next) => navigate({ to: "/catalog/$name", params: { name }, search: next === "overview" ? {} : { tab: next } })}
      onDeleted={(say) => toList(say, null)}
    />
  );
}

/** `/catalog/<name>/edit`: the entry's form. */
function CatalogEditRoute() {
  const { name } = useParams({ from: "/catalog/$name/edit" });
  return <CatalogEntryPage key={name} name={name} />;
}

/** A page that threw: the shell stays, the error and its stack are shown so they can be reported. */
export function RouteError({ error }: ErrorComponentProps) {
  const e = error instanceof Error ? error : new Error(String(error));
  return (
    <div className="sp-routeerror">
      <ErrorPanel onRetry={() => window.location.reload()}>{`This page failed: ${e.message}`}</ErrorPanel>
      {e.stack && (
        <details className="sp-errorstack">
          <summary>Details for a bug report</summary>
          <pre>{e.stack}</pre>
        </details>
      )}
    </div>
  );
}

function NotFoundRoute() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return <NotFound run={pathname.startsWith("/runs/")} />;
}

/** An old profile link: the profile's page below its compute; an unknown profile lands on All profiles. */
async function redirectProfile(name: string): Promise<never> {
  const compute = await getExecutionProfile(name).then((p) => p.compute, () => undefined);
  throw compute
    ? redirect({ to: "/compute/$name/profiles/$profile", params: { name: compute, profile: name }, replace: true })
    : redirect({ to: "/compute", search: { show: "profiles" }, replace: true });
}

/** An old new-profile link: on `compute`, else on the compute of the profile it duplicates, else on the
 * first compute that works; All profiles when none can be read. */
async function redirectNewProfile(search: { from?: string; compute?: string }): Promise<never> {
  const compute =
    search.compute ??
    (search.from ? await getExecutionProfile(search.from).then((p) => p.compute, () => undefined) : undefined) ??
    (await listComputes().then((l) => l.items.find((c) => c.usable)?.name, () => undefined));
  throw compute
    ? redirect({ to: "/compute/$name/profiles/new", params: { name: compute }, search: search.from ? { from: search.from } : {}, replace: true })
    : redirect({ to: "/compute", search: { show: "profiles" }, replace: true });
}

const root = createRootRoute({ component: AppShell, notFoundComponent: NotFoundRoute });
const routes = [
  createRoute({ getParentRoute: () => root, path: "/", component: HomePage }),
  createRoute({ getParentRoute: () => root, path: "/runs", component: RunsPage, validateSearch: runsSearch }),
  createRoute({ getParentRoute: () => root, path: "/performance", component: PerformancePage, validateSearch: performanceSearch }),
  // `/review?run=<id>` (the bell, Home): the gate that run waits at, else the queue
  createRoute({
    getParentRoute: () => root,
    path: "/review",
    component: ReviewPage,
    validateSearch: reviewSearch,
    beforeLoad: async ({ search }) => {
      if (!search.run) return;
      const id = await listGates({ run: search.run }).then((l) => l.items[0]?.id, () => undefined);
      throw id ? redirect({ to: "/review/$id", params: { id }, replace: true }) : redirect({ to: "/review", search: {}, replace: true });
    },
  }),
  createRoute({ getParentRoute: () => root, path: "/review/$id", component: GateRoute }),
  // today's /launch?location=&from= links land on the step that fits (launchLanding), values kept
  createRoute({
    getParentRoute: () => root,
    path: "/launch",
    validateSearch: launchSearch,
    beforeLoad: ({ search }) => {
      throw redirect({ to: "/launch/$step", params: { step: launchLanding(search) }, search, replace: true });
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/launch/$step",
    component: LaunchRoute,
    validateSearch: launchSearch,
    beforeLoad: ({ params, search }) => {
      if (!parseStep(params.step)) throw redirect({ to: "/launch/$step", params: { step: "pipeline" }, search, replace: true });
    },
  }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id", component: RunRoute, validateSearch: runSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/report", component: ReportRoute, validateSearch: reportSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/results", component: ResultsRoute, validateSearch: resultsSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/results/file", component: FileRoute, validateSearch: resultsSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/workdir", component: WorkdirRoute, validateSearch: resultsSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/workdir/file", component: WorkdirFileRoute, validateSearch: resultsSearch }),
  // The old selection links, /compute?c=<name>&on=<name>, land on that compute's page
  createRoute({
    getParentRoute: () => root,
    path: "/compute",
    component: ComputePage,
    validateSearch: computeSearch,
    beforeLoad: ({ search }) => {
      const name = search.c ?? search.on;
      if (name) throw redirect({ to: "/compute/$name", params: { name }, search: { ...(search.on && { tab: "profiles" as const }), ...(search.view && { view: search.view }) }, replace: true });
    },
  }),
  createRoute({ getParentRoute: () => root, path: "/compute/new", component: NewComputeRoute, validateSearch: fromSearch }),
  createRoute({ getParentRoute: () => root, path: "/compute/$name", component: ComputeRoute, validateSearch: detailSearch }),
  createRoute({ getParentRoute: () => root, path: "/compute/$name/profiles/new", component: NewProfileRoute, validateSearch: fromSearch }),
  createRoute({ getParentRoute: () => root, path: "/compute/$name/profiles/$profile", component: ProfileRoute }),
  // A profile belongs to one compute: the old /compute/profiles/... pages and /profiles... links land
  // on the matching page below its compute (a profile's compute is read from the API)
  createRoute({
    getParentRoute: () => root,
    path: "/compute/profiles/new",
    validateSearch: (s: Record<string, unknown>): { from?: string; compute?: string } => ({ ...fromSearch(s), ...(typeof s.compute === "string" && s.compute.length <= 64 ? { compute: s.compute } : {}) }),
    beforeLoad: ({ search }) => redirectNewProfile(search),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/compute/profiles/$name",
    beforeLoad: ({ params }) => redirectProfile(params.name),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/profiles",
    beforeLoad: () => {
      throw redirect({ to: "/compute", search: { show: "profiles" }, replace: true });
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/profiles/new",
    validateSearch: fromSearch,
    beforeLoad: ({ search }) => redirectNewProfile(search),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/profiles/$name",
    beforeLoad: ({ params }) => redirectProfile(params.name),
  }),
  // Environments became Compute and Profiles (#408), then one Compute section: an old link lands on it
  createRoute({
    getParentRoute: () => root,
    path: "/environments",
    beforeLoad: () => {
      throw redirect({ to: "/compute", replace: true });
    },
  }),
  createRoute({ getParentRoute: () => root, path: "/catalog", component: CatalogPage, validateSearch: listSearch }),
  // The Catalog became the Launchpad (its route stays /catalog): the new name lands on it
  createRoute({
    getParentRoute: () => root,
    path: "/launchpad",
    beforeLoad: () => {
      throw redirect({ to: "/catalog", replace: true });
    },
  }),
  createRoute({ getParentRoute: () => root, path: "/catalog/new", component: CatalogNewRoute, validateSearch: (s: Record<string, unknown>): { from?: string } => (typeof s.from === "string" ? { from: s.from } : {}) }),
  createRoute({ getParentRoute: () => root, path: "/catalog/$name", component: PipelineRoute, validateSearch: pipelineSearch }),
  createRoute({ getParentRoute: () => root, path: "/catalog/$name/edit", component: CatalogEditRoute }),
  createRoute({ getParentRoute: () => root, path: "/account", component: AccountPage }),
  createRoute({ getParentRoute: () => root, path: "/about", component: AboutPage }),
  // The page was called Profile, which clashes with Profiles (execution profiles): old links land on Account
  createRoute({
    getParentRoute: () => root,
    path: "/profile",
    beforeLoad: () => {
      throw redirect({ to: "/account" });
    },
  }),
  // Central mode, instance admins (P4 lot 5): the pages gate themselves, the server refuses the rest
  createRoute({
    getParentRoute: () => root,
    path: "/admin",
    beforeLoad: () => {
      throw redirect({ to: "/admin/users" });
    },
  }),
  createRoute({ getParentRoute: () => root, path: "/admin/users", component: UsersPage }),
  createRoute({ getParentRoute: () => root, path: "/admin/groups", component: GroupsPage }),
  createRoute({ getParentRoute: () => root, path: "/admin/audit", component: AuditPage }),
  createRoute({ getParentRoute: () => root, path: "/admin/health", component: HealthPage }),
  createRoute({
    getParentRoute: () => root,
    path: "/admin/runners",
    beforeLoad: () => {
      throw redirect({ to: "/admin/health", hash: "runners" });
    },
  }),
];

const routeTree = root.addChildren(routes);

/** The app's router; tests pass a memory history. */
export const createAppRouter = (history?: RouterHistory) => createRouter({ routeTree, history, defaultErrorComponent: RouteError });
export const router = createAppRouter();

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
