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
import { type WorkRoot, getExecutionProfile } from "./api";
import { AuditPage } from "./admin/AuditPage";
import { GroupsPage } from "./admin/GroupsPage";
import { RunnersPage } from "./admin/RunnersPage";
import { UsersPage } from "./admin/UsersPage";
import { CatalogEntryPage, CatalogPage } from "./catalog/CatalogPage";
import { ComputeItemPage, ComputePage, computeSearch } from "./compute/ComputePage";
import { fromSearch, listSearch, profileNewSearch } from "./compute/Managed";
import { ProfileItemPage } from "./compute/ProfilesPage";
import { HomePage } from "./home/HomePage";
import { LaunchPage } from "./launch/LaunchPage";
import { AccountPage } from "./profile/ProfilePage";
import { useRecentRuns } from "./launch/TryPipelines";
import { FilePreview } from "./runs/FilePreview";
import { ReportViewer, reportSearch } from "./runs/ReportViewer";
import { ResultsBrowser, resultsSearch } from "./runs/ResultsBrowser";
import { NotFound, RUN_ID, RunDetailPage, runSearch } from "./runs/RunDetailPage";
import { RunsPage, runsSearch } from "./runs/RunsPage";
import { AppShell } from "./shell/AppShell";
import { ErrorPanel } from "./shell/States";

// The four routes of 0.0.1 (mvp-0.0.1 §1) in the Paper shell (G4): home, the runs list and the
// run detail (P1 Task 20), and the launch form (Task 19); and the report viewer (Task 31) and the
// results browser (Task 32), and the preview of one results file (FU-P3-85c); the same two on a
// Nextflow attempt's work directory (FU-P3-85e), which need `task` and `attempt`; and the
// Compute and Profiles lists and forms (FU-P3-86f, #408); the Catalog list and form (FU-P3-87d); Profile (FU-P3-112).

/** `/launch?location=<pipeline>`: Launch opens on that pipeline (Home's pipeline links);
 * `/launch?from=<run ID>`: Copy to a new launch, prefilled from that run. */
export function launchSearch(search: Record<string, unknown>): { location?: string; from?: string } {
  if (typeof search.from === "string" && RUN_ID.test(search.from)) return { from: search.from };
  return typeof search.location === "string" && search.location !== "" ? { location: search.location } : {};
}

function LaunchRoute() {
  const navigate = useNavigate();
  // the root route passes unknown keys through: the search is read through launchSearch again
  const { location, from } = launchSearch(useSearch({ from: "/launch" }));
  const recent = useRecentRuns();
  return (
    <LaunchPage
      key={from ?? ""}
      onLaunched={(id) => navigate({ to: "/runs/$id", params: { id } })}
      recent={recent}
      initialLocation={location}
      copyFrom={from}
      onClear={() => navigate({ to: "/launch", search: {} })}
    />
  );
}

function RunRoute() {
  const { id } = useParams({ from: "/runs/$id" });
  // A malformed id (/runs/%E0) reaches the page as it is; the page shows its not-found state.
  return <RunDetailPage key={id} id={id} />;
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

/** `/compute/new?from=<name>` and `/compute/profiles/new?from=<name>&compute=<name>`: the form, prefilled from that item (Duplicate). */
function NewComputeRoute() {
  const { from } = fromSearch(useSearch({ from: "/compute/new" }));
  return <ComputeItemPage key={from ?? ""} name={null} from={from} />;
}

function ComputeRoute() {
  const { name } = useParams({ from: "/compute/$name" });
  return <ComputeItemPage key={name} name={name} />;
}

function NewProfileRoute() {
  const { from, compute } = profileNewSearch(useSearch({ from: "/compute/profiles/new" }));
  return <ProfileItemPage key={`${from ?? ""}:${compute ?? ""}`} name={null} from={from} compute={compute} />;
}

function ProfileRoute() {
  const { name } = useParams({ from: "/compute/profiles/$name" });
  return <ProfileItemPage key={name} name={name} />;
}

function CatalogEntryRoute() {
  const { name } = useParams({ from: "/catalog/$name" });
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

const root = createRootRoute({ component: AppShell, notFoundComponent: NotFoundRoute });
const routes = [
  createRoute({ getParentRoute: () => root, path: "/", component: HomePage }),
  createRoute({ getParentRoute: () => root, path: "/runs", component: RunsPage, validateSearch: runsSearch }),
  createRoute({ getParentRoute: () => root, path: "/launch", component: LaunchRoute, validateSearch: launchSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id", component: RunRoute, validateSearch: runSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/report", component: ReportRoute, validateSearch: reportSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/results", component: ResultsRoute, validateSearch: resultsSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/results/file", component: FileRoute, validateSearch: resultsSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/workdir", component: WorkdirRoute, validateSearch: resultsSearch }),
  createRoute({ getParentRoute: () => root, path: "/runs/$id/workdir/file", component: WorkdirFileRoute, validateSearch: resultsSearch }),
  createRoute({ getParentRoute: () => root, path: "/compute", component: ComputePage, validateSearch: computeSearch }),
  createRoute({ getParentRoute: () => root, path: "/compute/new", component: NewComputeRoute, validateSearch: fromSearch }),
  createRoute({ getParentRoute: () => root, path: "/compute/$name", component: ComputeRoute }),
  createRoute({ getParentRoute: () => root, path: "/compute/profiles/new", component: NewProfileRoute, validateSearch: profileNewSearch }),
  createRoute({ getParentRoute: () => root, path: "/compute/profiles/$name", component: ProfileRoute }),
  // Profiles joined Compute: their pages are the Compute workspace (a profile's table, on its compute)
  // and the forms below /compute/profiles; an old /profiles link lands on the matching selection.
  createRoute({
    getParentRoute: () => root,
    path: "/profiles",
    beforeLoad: () => {
      throw redirect({ to: "/compute", replace: true });
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/profiles/new",
    validateSearch: fromSearch,
    beforeLoad: ({ search }) => {
      throw redirect({ to: "/compute/profiles/new", search: { from: search.from }, replace: true });
    },
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/profiles/$name",
    beforeLoad: async ({ params }) => {
      const compute = await getExecutionProfile(params.name).then((p) => p.compute, () => undefined);
      throw redirect({ to: "/compute", search: compute ? { c: compute } : {}, replace: true });
    },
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
  createRoute({ getParentRoute: () => root, path: "/catalog/new", component: () => <CatalogEntryPage name={null} /> }),
  createRoute({ getParentRoute: () => root, path: "/catalog/$name", component: CatalogEntryRoute }),
  createRoute({ getParentRoute: () => root, path: "/account", component: AccountPage }),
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
  createRoute({ getParentRoute: () => root, path: "/admin/runners", component: RunnersPage }),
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
