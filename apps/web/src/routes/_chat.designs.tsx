import { useAtomValue } from "@effect/atom-react";
import {
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@cctools/client-runtime/environment";
import { designRows } from "@cctools/client-runtime/state/design-rows";
import { threadKey } from "@cctools/client-runtime/state/entities";
import { isChatsProject } from "@cctools/client-runtime/state/projects";
import { isAtomCommandInterrupted } from "@cctools/client-runtime/state/runtime";
import { presentThreadShell } from "@cctools/client-runtime/state/shell";
import { EnvironmentId, ProjectId } from "@cctools/contracts/baseSchemas";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { PenToolIcon, PlusIcon } from "lucide-react";

import { RelativeTime } from "../components/RelativeTime";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../components/WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../components/WorkspacePageContainer";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { Button } from "../components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../components/ui/empty";
import { SidebarInset } from "../components/ui/sidebar";
import { Spinner } from "../components/ui/spinner";
import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { isElectron } from "../env";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useThreadActions } from "../hooks/useThreadActions";
import { useArchivedThreadSnapshots } from "../lib/archivedThreadsState";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { useRightPanelStore } from "../rightPanelStore";
import {
  useHiddenThreadKeys,
  useProject,
  useServerConfigs,
  useThreadShellsForProjectRefs,
} from "../state/entities";
import { environmentUnreachableAtom } from "../state/presentation";
import { buildThreadRouteParams } from "../threadRoutes";

const decodeEnvironmentId = Schema.decodeUnknownOption(EnvironmentId);
const decodeProjectId = Schema.decodeUnknownOption(ProjectId);

interface DesignsSearch {
  readonly environmentId?: EnvironmentId | undefined;
  readonly projectId?: ProjectId | undefined;
}

function DesignsPage() {
  const gt = useGT();
  const { environmentId, projectId } = Route.useSearch();
  const projectRef = environmentId && projectId ? scopeProjectRef(environmentId, projectId) : null;
  const project = useProject(projectRef);
  const serverConfigs = useServerConfigs();
  const serverConfig = environmentId ? (serverConfigs.get(environmentId) ?? null) : null;
  // Server configs cover enabled machines only, so a removed or disabled one would never load.
  const machineGone = useAtomValue(environmentUnreachableAtom(environmentId ?? null));
  const enabled = serverConfig?.settings.designModeEnabled === true;
  const hiddenKeys = useHiddenThreadKeys();
  const activeShells = useThreadShellsForProjectRefs(
    enabled && projectRef ? [projectRef] : [],
  ).filter((shell) => !hiddenKeys.has(threadKey(scopeThreadRef(shell.environmentId, shell.id))));
  const archived = useArchivedThreadSnapshots(enabled && environmentId ? [environmentId] : []);
  const archivedShells = archived.snapshots.flatMap((entry) =>
    entry.snapshot.threads
      .filter((thread) => thread.projectId === projectId)
      .map((thread) => presentThreadShell(entry.environmentId, thread)),
  );
  const archivedKeys = new Set(
    archivedShells.map((shell) => scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id))),
  );
  const rows = designRows([...activeShells, ...archivedShells]);
  const openNewThread = useNewThreadHandler();
  const { unarchiveThread } = useThreadActions();
  const startDesign = () => {
    if (projectRef)
      void openNewThread(projectRef, { envMode: "local", worktreePath: null, design: true });
  };
  // The thread route sends an archived thread home, so an archived design comes back first.
  const openArchivedDesign = async (row: (typeof rows)[number]) => {
    const result = await unarchiveThread(row.threadRef, { navigate: true });
    if (result._tag === "Success") {
      useRightPanelStore.getState().open(row.threadRef, "design");
    } else if (!isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({ type: "error", title: gt`Failed to unarchive thread` }),
      );
    }
  };

  // Design chats are code threads, so the Chats project has no Designs page.
  if (
    projectRef === null ||
    machineGone ||
    (project !== null && isChatsProject(project, serverConfig?.chatsWorkspaceRoot))
  ) {
    return <Navigate to="/" replace />;
  }

  return (
    <SidebarInset
      {...workspaceAreaProps("designs", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <WorkspacePageHeader electron={isElectron} className="bg-background">
        <WorkspaceBreadcrumb ariaLabel={gt`Designs breadcrumb`}>
          {project ? <WorkspaceBreadcrumbItem>{project.title}</WorkspaceBreadcrumbItem> : null}
          <WorkspaceBreadcrumbItem current>
            <h1 className="truncate">
              <T context="page title, list of designs">Designs</T>
            </h1>
          </WorkspaceBreadcrumbItem>
        </WorkspaceBreadcrumb>
        <div className="min-w-0 flex-1" />
        {enabled && project && rows.length > 0 ? (
          <Button size="compact" className="[-webkit-app-region:no-drag]" onClick={startDesign}>
            <PlusIcon />
            <T>New design</T>
          </Button>
        ) : null}
      </WorkspacePageHeader>
      <div className="topbar-scroll-fade scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer width="expanded" className="min-h-full gap-4">
          {serverConfig === null || (enabled && rows.length === 0 && archived.isLoading) ? (
            <div className="flex justify-center pt-8">
              <Spinner size="md" tone="muted" />
            </div>
          ) : !enabled ? (
            <Empty>
              <EmptyMedia variant="icon">
                <PenToolIcon />
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>
                  <T>Design mode is off</T>
                </EmptyTitle>
                <EmptyDescription>
                  <T>
                    Turn it on for this machine in{" "}
                    <Link
                      to="/settings/labs"
                      search={{ machine: environmentId }}
                      className="underline underline-offset-2"
                    >
                      Settings → Labs
                    </Link>
                    .
                  </T>
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : rows.length === 0 ? (
            <Empty>
              <EmptyMedia variant="icon">
                <PenToolIcon />
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>
                  {archived.error !== null ? (
                    gt`Could not load archived threads`
                  ) : (
                    <T>No designs yet</T>
                  )}
                </EmptyTitle>
                {archived.error === null ? (
                  <EmptyDescription>
                    <T>
                      A design chat works in the project folder and keeps each version you make.
                    </T>
                  </EmptyDescription>
                ) : null}
              </EmptyHeader>
              {project || archived.error !== null ? (
                <EmptyContent>
                  {project ? (
                    <Button onClick={startDesign}>
                      <PlusIcon />
                      <T>New design</T>
                    </Button>
                  ) : null}
                  {archived.error !== null ? (
                    <Button variant="outline" onClick={archived.refresh}>
                      <T>Try again</T>
                    </Button>
                  ) : null}
                </EmptyContent>
              ) : null}
            </Empty>
          ) : (
            <ul className="flex flex-col">
              {rows.map((row) => {
                const content = (
                  <>
                    <PenToolIcon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{row.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {row.latestVersion === 0
                        ? gt`No version yet`
                        : gt`Version ${{ version: row.latestVersion }}`}
                    </span>
                    <span className="w-20 shrink-0 text-end text-xs text-muted-foreground">
                      <RelativeTime timestamp={row.updatedAt} />
                    </span>
                  </>
                );
                const rowClassName =
                  "flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm hover:bg-accent";
                return (
                  <li key={row.designId}>
                    {/* An archived chat has no link to follow until it is unarchived. */}
                    {archivedKeys.has(scopedThreadKey(row.threadRef)) ? (
                      <button
                        type="button"
                        onClick={() => void openArchivedDesign(row)}
                        className={rowClassName}
                      >
                        {content}
                      </button>
                    ) : (
                      <Link
                        to="/$environmentId/$threadId"
                        params={buildThreadRouteParams(row.threadRef)}
                        onClick={() => useRightPanelStore.getState().open(row.threadRef, "design")}
                        className={rowClassName}
                      >
                        {content}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </WorkspacePageContainer>
      </div>
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/designs")({
  // Both keys are always set so raw parent search values do not survive the router's merge.
  validateSearch: (raw: Record<string, unknown>): DesignsSearch => ({
    environmentId: Option.getOrUndefined(decodeEnvironmentId(raw.environmentId)),
    projectId: Option.getOrUndefined(decodeProjectId(raw.projectId)),
  }),
  component: DesignsPage,
});
