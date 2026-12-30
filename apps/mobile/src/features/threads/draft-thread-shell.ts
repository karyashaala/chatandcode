import { presentThreadShell } from "@cctools/client-runtime/state/shell";
import type { EnvironmentId, ThreadId, ProjectId } from "@cctools/contracts/baseSchemas";
import type { ModelSelection } from "@cctools/contracts/modelSelection";
import type { RuntimeMode, ProviderInteractionMode } from "@cctools/contracts/providerPolicy";
import * as DateTime from "effect/DateTime";
import { mSource, msg } from "gt-react-native";

import type { MessageResolver } from "../../i18n/messages";

export function draftThreadShell(
  input: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly projectId: ProjectId;
    readonly modelSelection: ModelSelection;
    readonly runtimeMode: RuntimeMode;
    readonly interactionMode: ProviderInteractionMode;
    readonly branch: string | null;
    readonly worktreePath: string | null;
    readonly createdAt: string;
    readonly chatSubMode: "chat" | "work";
  },
  resolve: MessageResolver = mSource,
) {
  const timestamp = DateTime.makeUnsafe(input.createdAt);
  return presentThreadShell(input.environmentId, {
    id: input.threadId,
    projectId: input.projectId,
    title: resolve(msg("New thread")),
    providerInstanceId: input.modelSelection.instanceId,
    modelSelection: input.modelSelection,
    runtimeMode: input.runtimeMode,
    interactionMode: input.interactionMode,
    branch: input.branch,
    pullRequests: [],
    worktreePath: input.worktreePath,
    linkedPullRequest: null,
    branchPullRequest: null,
    lineage: { rootThreadId: input.threadId, parentThreadId: null, relationshipToParent: null },
    forkedFrom: null,
    createdBy: "user",
    creationSource: "mobile",
    activeProviderThreadId: null,
    latestRunId: null,
    activeRunId: null,
    status: "idle",
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: timestamp,
    hasActionableProposedPlan: false,
    itemCount: 0,
    visibleItemCount: 0,
    chatSubMode: input.chatSubMode,
    activityCounts: { commands: 0, fileChanges: 0, searches: 0, otherTools: 0, messages: 0 },
    createdAt: timestamp,
    updatedAt: timestamp,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    deletedAt: null,
  });
}
