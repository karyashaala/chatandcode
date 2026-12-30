import { useAtomValue } from "@effect/atom-react";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@cctools/client-runtime/environment";
import { designRows } from "@cctools/client-runtime/state/design-rows";
import { threadKey } from "@cctools/client-runtime/state/entities";
import { isChatsProject, isScratchProject } from "@cctools/client-runtime/state/projects";
import { presentThreadShell } from "@cctools/client-runtime/state/shell";
import { EnvironmentId, ProjectId } from "@cctools/contracts/baseSchemas";
import type { ServerConfig } from "@cctools/contracts/server";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { useMemo, useRef } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RelativeTime } from "../../components/RelativeTime";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { EmptyState } from "../../components/ui/EmptyState";
import { ListRow } from "../../components/ui/ListRow";
import { ListSection } from "../../components/ui/ListSection";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useEnvironmentServerConfig, useProject } from "../../state/entities";
import { useEnvironmentPresentation } from "../../state/presentation";
import { environmentThreadShells } from "../../state/threads";
import {
  createNewTaskDraft,
  updateComposerDraftSettings,
  waitForComposerDraftsLoaded,
} from "../../state/use-composer-drafts";
import { useArchivedThreadSnapshots } from "../archive/useArchivedThreadSnapshots";
import { useArchivedThreadListActions } from "../home/useThreadListActions";
import { useOpenThread } from "../threads/thread-inspector-navigation";

/** A design works in a project folder, so Scratch and the Chats project have none. */
export function canStartDesign(
  project: { readonly workspaceRoot: string; readonly isScratch?: true },
  serverConfig: ServerConfig,
) {
  return (
    !isScratchProject(project, serverConfig.scratchWorkspaceRoot) &&
    !isChatsProject(project, serverConfig.chatsWorkspaceRoot)
  );
}

type DesignsParams = {
  readonly environmentId: string;
  readonly projectId: string;
};

export function DesignsRouteScreen({ route }: StaticScreenProps<DesignsParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const environmentId = EnvironmentId.make(route.params.environmentId);
  const projectId = ProjectId.make(route.params.projectId);
  const project = useProject({ environmentId, projectId });
  const serverConfig = useEnvironmentServerConfig(environmentId);
  const environment = useEnvironmentPresentation(environmentId);
  const phase = environment.presentation?.connection.phase;
  // Once the catalog is loaded, a removed, disabled or unsupported machine never loads, and an
  // offline or blocked one has nothing to show until it connects.
  const machineGone =
    environment.isReady &&
    (environment.presentation === null ||
      !environment.presentation.entry.enabled ||
      phase === "unsupported" ||
      (serverConfig === null && (phase === "offline" || phase === "error")));
  const canStart = Boolean(project && serverConfig && canStartDesign(project, serverConfig));
  const noFolder = Boolean(project && serverConfig) && !canStart;
  const enabled = !machineGone && serverConfig?.settings.designModeEnabled === true;
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  const activeShells = useAtomValue(
    environmentThreadShells.threadShellsForProjectRefsAtom(
      enabled ? [scopeProjectRef(environmentId, projectId)] : [],
    ),
  ).filter((shell) => !hiddenKeys.has(threadKey(scopeThreadRef(shell.environmentId, shell.id))));
  const archivedEnvironmentIds = useMemo(
    () => (enabled ? [environmentId] : []),
    [enabled, environmentId],
  );
  const archived = useArchivedThreadSnapshots(archivedEnvironmentIds);
  const archivedShells = archived.snapshots.flatMap((entry) =>
    entry.snapshot.threads
      .filter((thread) => thread.projectId === projectId)
      .map((thread) => presentThreadShell(entry.environmentId, thread)),
  );
  const archivedByKey = new Map(
    archivedShells.map((shell) => [
      scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)),
      shell,
    ]),
  );
  const rows = enabled ? designRows([...activeShells, ...archivedShells]) : [];
  const openThread = useOpenThread();
  // An archived chat comes back first, the way the Archive screen restores one.
  const { unarchiveThread } = useArchivedThreadListActions((thread) =>
    openThread({ environmentId: thread.environmentId, threadId: thread.id }),
  );
  // Two taps during a cold drafts load would otherwise each push a draft.
  const starting = useRef(false);
  const startDesign = async () => {
    if (starting.current) return;
    starting.current = true;
    const loaded = await waitForComposerDraftsLoaded().then(
      () => true,
      () => false,
    );
    starting.current = false;
    if (!loaded) {
      Dialog.alert(gt`New design`, gt`Drafts could not be loaded.`);
      return;
    }
    const draftId = createNewTaskDraft({ environmentId, projectId });
    updateComposerDraftSettings(draftId, { design: true });
    // Pushed like the rows, so Back returns here.
    navigation.dispatch(
      StackActions.push("Thread", {
        draft: {
          environmentId,
          projectId,
          title: project?.title ?? gt`New design`,
          draftId,
        },
      }),
    );
  };
  const newDesignButton = (
    <Button label={gt`New design`} icon="plus" tone="primary" onPress={() => void startDesign()} />
  );

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <AppBar
        title={gt({ context: "page title, list of designs" })`Designs`}
        onBack={() => navigation.goBack()}
        actions={
          enabled && canStart && rows.length > 0
            ? [
                {
                  accessibilityLabel: gt`New design`,
                  icon: "plus",
                  onPress: () => void startDesign(),
                },
              ]
            : undefined
        }
      />
      <ScreenContent>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          showsVerticalScrollIndicator={false}
          className="flex-1"
          contentContainerClassName="gap-6 px-5 pt-4"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
        >
          {machineGone ? (
            <EmptyState
              variant="plain"
              title={gt`Environment unavailable`}
              detail={gt`This environment is not connected.`}
            />
          ) : serverConfig === null || (enabled && rows.length === 0 && archived.isLoading) ? (
            <View className="items-center py-16">
              <AppActivityIndicator colorClassName="accent-icon" />
            </View>
          ) : !enabled ? (
            <EmptyState
              variant="plain"
              title={gt`Design mode is off`}
              detail={gt`Turn it on for this machine in Settings → Labs.`}
              actionLabel={gt`Open Labs`}
              onAction={() => navigation.navigate("SettingsLabs")}
            />
          ) : (
            <>
              {archived.error !== null ? (
                <EmptyState
                  title={gt`Could not load archived threads`}
                  detail={gt`Check the connection and try again.`}
                  action={
                    <Button label={gt`Try again`} tone="secondary" onPress={archived.refresh} />
                  }
                />
              ) : null}
              {rows.length > 0 ? (
                <ListSection title={project?.title}>
                  {rows.map((row) => {
                    const archivedShell = archivedByKey.get(scopedThreadKey(row.threadRef));
                    return (
                      <ListRow
                        key={row.designId}
                        icon="paintbrush"
                        label={row.title}
                        description={
                          row.latestVersion === 0
                            ? gt`No version yet`
                            : gt`Version ${{ version: row.latestVersion }}`
                        }
                        meta={
                          <Text textRole="footnote" className="text-foreground-muted">
                            <RelativeTime timestamp={row.updatedAt} />
                          </Text>
                        }
                        onPress={() =>
                          archivedShell
                            ? unarchiveThread(archivedShell)
                            : openThread({
                                environmentId: row.threadRef.environmentId,
                                threadId: row.threadRef.threadId,
                              })
                        }
                      />
                    );
                  })}
                </ListSection>
              ) : archived.error === null ? (
                <EmptyState
                  variant="plain"
                  title={noFolder ? gt`Designs need a project folder` : gt`No designs yet`}
                  detail={gt`A design chat works in the project folder and keeps each version you make.`}
                  action={canStart ? newDesignButton : undefined}
                />
              ) : canStart ? (
                newDesignButton
              ) : null}
            </>
          )}
        </ScrollView>
      </ScreenContent>
    </View>
  );
}
