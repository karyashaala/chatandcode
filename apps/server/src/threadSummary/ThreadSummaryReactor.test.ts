import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import {
  EnvironmentId,
  EventId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
} from "@cctools/contracts/baseSchemas";
import {
  type OrchestrationV2AppThread,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
} from "@cctools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@cctools/contracts/providerInstance";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ThreadSummaryReactor from "./ThreadSummaryReactor.ts";
import * as ThreadSummaryService from "./ThreadSummaryService.ts";

const at = DateTime.makeUnsafe(0);
const modelSelection = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6-luna" };

const threadOf = (
  threadId: ThreadId,
  patch: Partial<OrchestrationV2AppThread> = {},
): OrchestrationV2AppThread => ({
  chatSubMode: "chat",
  createdBy: "user",
  creationSource: "web",
  id: threadId,
  projectId: ProjectId.make("project:summary-reactor"),
  title: "Summary reactor",
  providerInstanceId: modelSelection.instanceId,
  modelSelection,
  runtimeMode: "full-access",
  interactionMode: "default",
  branch: null,
  worktreePath: null,
  activeProviderThreadId: null,
  lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
  forkedFrom: null,
  createdAt: at,
  updatedAt: at,
  archivedAt: null,
  settledOverride: null,
  settledAt: null,
  lastVisitedAt: null,
  deletedAt: null,
  ...patch,
});

const updatedRun = (
  threadId: ThreadId,
  status: OrchestrationV2Run["status"] = "completed",
): OrchestrationV2DomainEvent => ({
  id: EventId.make(`event:${threadId}:${status}`),
  type: "run.updated",
  threadId,
  runId: RunId.make(`run:${threadId}`),
  occurredAt: at,
  payload: {
    id: RunId.make(`run:${threadId}`),
    threadId,
    ordinal: 1,
    providerInstanceId: modelSelection.instanceId,
    modelSelection,
    providerThreadId: null,
    userMessageId: MessageId.make(`message:${threadId}`),
    rootNodeId: null,
    activeAttemptId: null,
    status,
    requestedAt: at,
    startedAt: at,
    completedAt: status === "running" ? null : at,
    checkpointId: null,
    contextHandoffId: null,
  },
});

const withReactor = <A, E, R>(
  body: (harness: {
    readonly writes: Array<{ readonly threadId: ThreadId; readonly mode: "update" | "rewrite" }>;
    readonly forgets: Array<ThreadId>;
  }) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const writes: Array<{ readonly threadId: ThreadId; readonly mode: "update" | "rewrite" }> = [];
    const forgets: Array<ThreadId> = [];
    const layer = ThreadSummaryReactor.layer.pipe(
      Layer.provide(
        Layer.succeed(
          ThreadSummaryService.ThreadSummaryService,
          ThreadSummaryService.ThreadSummaryService.of({
            get: () => Effect.die("Unexpected summary read"),
            write: (threadId, { mode }) =>
              Effect.sync(() => {
                writes.push({ threadId, mode });
                return { summary: null, run: null, turnsBehind: 0, started: true };
              }),
            forget: (threadId) =>
              Effect.sync(() => {
                forgets.push(threadId);
              }),
          }),
        ),
      ),
      Layer.provide(
        Layer.succeed(Orchestrator.OrchestratorV2, {
          streamDomainEvents: Stream.empty,
        } as unknown as Orchestrator.OrchestratorV2["Service"]),
      ),
      Layer.provideMerge(ServerSettings.layerTest({ threadSummariesEnabled: true })),
      Layer.provideMerge(
        ProjectionStore.layer.pipe(
          Layer.provide(NodeCrypto.layerDigest),
          Layer.provide(SqlitePersistence.layerMemory),
        ),
      ),
    );
    return yield* body({ writes, forgets }).pipe(Effect.provide(layer));
  });

it.effect("updates a completed listed thread and respects the current setting", () =>
  withReactor(({ writes, forgets }) =>
    Effect.gen(function* () {
      const reactor = yield* ThreadSummaryReactor.ThreadSummaryReactor;
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const settings = yield* ServerSettings.ServerSettingsService;
      const threadId = ThreadId.make("thread:summary-reactor:listed");
      const event = updatedRun(threadId);
      yield* projections.apply({
        id: EventId.make(`event:${threadId}:created`),
        type: "thread.created",
        threadId,
        occurredAt: at,
        payload: threadOf(threadId),
      });
      yield* projections.apply(event);
      yield* reactor.handle(event);
      assert.deepEqual(writes, [{ threadId, mode: "update" }]);
      assert.deepEqual(forgets, []);

      yield* settings.updateSettings({ threadSummariesEnabled: false });
      yield* reactor.handle(event);
      assert.deepEqual(writes, [{ threadId, mode: "update" }]);
      assert.deepEqual(forgets, []);
    }),
  ),
);

it.effect("skips ineligible threads and running runs", () =>
  withReactor(({ writes, forgets }) =>
    Effect.gen(function* () {
      const reactor = yield* ThreadSummaryReactor.ThreadSummaryReactor;
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const parentId = ThreadId.make("thread:summary-reactor:parent");
      for (const { label, thread, status } of [
        {
          label: "subagent",
          thread: threadOf(ThreadId.make("thread:summary-reactor:subagent"), {
            lineage: {
              parentThreadId: parentId,
              relationshipToParent: "subagent",
              rootThreadId: parentId,
            },
          }),
          status: "completed",
        },
        {
          label: "side-chat",
          thread: threadOf(ThreadId.make("thread:summary-reactor:side-chat"), {
            lineage: {
              parentThreadId: null,
              relationshipToParent: null,
              rootThreadId: ThreadId.make("thread:summary-reactor:side-chat"),
              sideChat: true,
            },
          }),
          status: "completed",
        },
        {
          label: "workflow-step",
          thread: threadOf(ThreadId.make("thread:summary-reactor:workflow-step"), {
            lineage: {
              parentThreadId: null,
              relationshipToParent: null,
              rootThreadId: ThreadId.make("thread:summary-reactor:workflow-step"),
              workflowStep: true,
            },
          }),
          status: "completed",
        },
        {
          label: "delegated",
          thread: threadOf(ThreadId.make("thread:summary-reactor:delegated"), {
            delegatedFrom: {
              environmentId: EnvironmentId.make("environment:summary-reactor:remote"),
              threadId: parentId,
              title: "Parent",
            },
          }),
          status: "completed",
        },
        {
          label: "archived",
          thread: threadOf(ThreadId.make("thread:summary-reactor:archived"), { archivedAt: at }),
          status: "completed",
        },
        {
          label: "running",
          thread: threadOf(ThreadId.make("thread:summary-reactor:running")),
          status: "running",
        },
      ] satisfies ReadonlyArray<{
        label: string;
        thread: OrchestrationV2AppThread;
        status: OrchestrationV2Run["status"];
      }>) {
        const event = updatedRun(thread.id, status);
        yield* projections.apply({
          id: EventId.make(`event:${thread.id}:created`),
          type: "thread.created",
          threadId: thread.id,
          occurredAt: at,
          payload: thread,
        });
        yield* projections.apply(event);
        yield* reactor.handle(event);
        assert.deepEqual(writes, [], label);
        assert.deepEqual(forgets, [], label);
      }
    }),
  ),
);

it.effect("forgets a deleted thread even when summaries are disabled", () =>
  withReactor(({ writes, forgets }) =>
    Effect.gen(function* () {
      const reactor = yield* ThreadSummaryReactor.ThreadSummaryReactor;
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const settings = yield* ServerSettings.ServerSettingsService;
      const threadId = ThreadId.make("thread:summary-reactor:deleted");
      const thread = threadOf(threadId);
      yield* settings.updateSettings({ threadSummariesEnabled: false });
      yield* projections.apply({
        id: EventId.make(`event:${threadId}:created`),
        type: "thread.created",
        threadId,
        occurredAt: at,
        payload: thread,
      });
      const deletion: OrchestrationV2DomainEvent = {
        id: EventId.make(`event:${threadId}:deleted`),
        type: "thread.deleted",
        threadId,
        occurredAt: at,
        payload: { ...thread, deletedAt: at, updatedAt: at },
      };
      yield* projections.apply(deletion);
      yield* reactor.handle(deletion);
      assert.deepEqual(writes, []);
      assert.deepEqual(forgets, [threadId]);
    }),
  ),
);
