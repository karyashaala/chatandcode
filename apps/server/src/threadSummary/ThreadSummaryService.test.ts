import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Tracer from "effect/Tracer";
import * as SqlClient from "effect/sql/SqlClient";

import {
  CommandId,
  EventId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@cctools/contracts/baseSchemas";
import { TextGenerationError } from "@cctools/contracts/git";
import {
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
} from "@cctools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@cctools/contracts/providerInstance";
import { type ServerProvider } from "@cctools/contracts/server";
import {
  THREAD_SUMMARY_VERSION,
  type ThreadSummary,
  type ThreadSummaryContent,
} from "@cctools/contracts/threadSummary";
import type * as ProviderAdapter from "@cctools/provider-core/server/ProviderAdapter";

import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as EffectOutbox from "../orchestration-v2/EffectOutbox.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ThreadSummaries from "../persistence/ThreadSummaries.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as ThreadSummaryService from "./ThreadSummaryService.ts";

const LUNA = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6-luna" };
const EPOCH = "1970-01-01T00:00:00.000Z";
const at = DateTime.makeUnsafe(0);

const adapter = {
  instanceId: LUNA.instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("No provider process needed for summaries"),
} as ProviderAdapter.ProviderAdapter["Service"];
const layerDatabase = SqlitePersistence.layerMemory;
const makeTestLayer = () =>
  Layer.mergeAll(
    layerDatabase,
    ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layerDigest), Layer.provide(layerDatabase)),
    EffectOutbox.layer.pipe(Layer.provide(layerDatabase)),
    ProviderReplayHarness.layerWithRegistry(
      { name: "thread-summaries" },
      ProviderAdapterRegistry.layerFromAdapters([adapter]),
      { databaseLayer: layerDatabase, runEffectWorker: false },
    ),
  );

const content = (catchUp: string): ThreadSummaryContent => ({
  catchUp,
  needsYou: null,
  afterThat: null,
  story: [],
  decisions: [],
  links: [],
});

const storedAt = (cursor: number): ThreadSummary => ({
  ...content("old"),
  version: THREAD_SUMMARY_VERSION,
  writtenAt: "2026-12-01T00:00:00.000Z",
  modelSelection: LUNA,
  coveredThroughRunOrdinal: cursor,
  rolledBackRunsCovered: 0,
});

interface ModelCall {
  readonly input: TextGeneration.ThreadSummaryGenerationInput;
  readonly reply: Deferred.Deferred<ThreadSummaryContent, TextGenerationError>;
}

const runOf = (threadId: ThreadId, ordinal: number): OrchestrationV2Run => ({
  id: RunId.make(`run:${threadId}:${ordinal}`),
  threadId,
  ordinal,
  providerInstanceId: LUNA.instanceId,
  modelSelection: LUNA,
  providerThreadId: null,
  userMessageId: MessageId.make(`message:${threadId}:${ordinal}`),
  rootNodeId: null,
  activeAttemptId: null,
  status: "completed",
  requestedAt: at,
  startedAt: at,
  completedAt: at,
  checkpointId: null,
  contextHandoffId: null,
});

const itemBase = (run: OrchestrationV2Run, ordinal: number) => ({
  id: TurnItemId.make(`item:${run.id}:${ordinal}`),
  threadId: run.threadId,
  runId: run.id,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal,
  status: "completed" as const,
  title: null,
  startedAt: at,
  completedAt: at,
  updatedAt: at,
});

/** Completed runs, each with a user question and an answer. */
const addRuns = (
  threadId: ThreadId,
  runs: ReadonlyArray<{ readonly ordinal: number; readonly question?: string }>,
) =>
  Effect.flatMap(EventSink.EventSinkV2, (eventSink) =>
    eventSink.write({
      events: runs.flatMap(({ ordinal, question }): Array<OrchestrationV2DomainEvent> => {
        const run = runOf(threadId, ordinal);
        const event = { threadId, runId: run.id, occurredAt: at };
        return [
          { ...event, id: EventId.make(`${run.id}:created`), type: "run.created", payload: run },
          {
            ...event,
            id: EventId.make(`${run.id}:question`),
            type: "turn-item.updated",
            payload: {
              ...itemBase(run, ordinal * 10),
              type: "user_message",
              messageId: run.userMessageId,
              inputIntent: "turn_start",
              text: question ?? `Question ${ordinal}`,
              attachments: [],
              createdBy: "user",
              creationSource: "web",
            },
          },
          {
            ...event,
            id: EventId.make(`${run.id}:answer`),
            type: "turn-item.updated",
            payload: {
              ...itemBase(run, ordinal * 10 + 1),
              type: "assistant_message",
              messageId: MessageId.make(`${run.userMessageId}:answer`),
              text: `Answer ${ordinal}`,
              streaming: false,
            },
          },
        ];
      }),
    }),
  );

const seed = (
  threadId: ThreadId,
  runs: ReadonlyArray<{ readonly ordinal: number; readonly question?: string }>,
) =>
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    yield* orchestrator.dispatch({
      type: "thread.create",
      commandId: CommandId.make(`create:${threadId}`),
      threadId,
      projectId: ProjectId.make("project:summaries"),
      title: "Summary thread",
      modelSelection: LUNA,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      createdBy: "user",
      creationSource: "web",
    });
    yield* addRuns(threadId, runs);
  });

const setRunStatus = (threadId: ThreadId, ordinal: number, status: OrchestrationV2Run["status"]) =>
  Effect.flatMap(EventSink.EventSinkV2, (eventSink) =>
    eventSink.write({
      events: [
        {
          id: EventId.make(`run:${threadId}:${ordinal}:${status}`),
          type: "run.updated",
          threadId,
          runId: runOf(threadId, ordinal).id,
          occurredAt: at,
          payload: { ...runOf(threadId, ordinal), status },
        },
      ],
    }),
  );

/** Runs `body` against a fresh service whose model waits for the test to answer each call. */
const withService = <A, E, R>(
  body: (harness: {
    readonly calls: Queue.Queue<ModelCall>;
    readonly providers: Ref.Ref<ReadonlyArray<ServerProvider>>;
    readonly write: (
      threadId: ThreadId,
    ) => ReturnType<ThreadSummaryService.ThreadSummaryService["Service"]["write"]>;
    /** Waits until a write pass has ended and recorded the thread's next state. */
    readonly passEnded: Effect.Effect<void>;
  }) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const calls = yield* Queue.unbounded<ModelCall>();
    const providers = yield* Ref.make<ReadonlyArray<ServerProvider>>([]);
    const ended = yield* Queue.unbounded<void>();
    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        if (options.name !== "ThreadSummaryService.pass") return span;
        const end = span.end.bind(span);
        span.end = (endTime, exit) => {
          end(endTime, exit);
          Queue.offerUnsafe(ended, undefined);
        };
        return span;
      },
    });
    const generate = (input: TextGeneration.ThreadSummaryGenerationInput) =>
      Deferred.make<ThreadSummaryContent, TextGenerationError>().pipe(
        Effect.tap((reply) => Queue.offer(calls, { input, reply })),
        Effect.flatMap(Deferred.await),
      );
    const layer = ThreadSummaryService.layer.pipe(
      Layer.provideMerge(ThreadSummaries.layer),
      Layer.provide(
        Layer.succeed(TextGeneration.TextGeneration, {
          generateThreadSummary: generate,
        } as unknown as TextGeneration.TextGeneration["Service"]),
      ),
      Layer.provide(
        Layer.succeed(ProviderRegistry.ProviderRegistry, {
          getProviders: Ref.get(providers),
        } as unknown as ProviderRegistry.ProviderRegistry["Service"]),
      ),
      Layer.provide(
        Layer.succeed(ProjectService.ProjectService, {
          getShell: () => Effect.succeedSome({ title: "Acme", workspaceRoot: "/acme" }),
        } as unknown as ProjectService.ProjectService["Service"]),
      ),
      Layer.provideMerge(
        ServerSettings.layerTest({
          threadSummariesEnabled: true,
          threadSummaryModelSelection: LUNA,
        }),
      ),
      Layer.provideMerge(makeTestLayer()),
    );
    return yield* Effect.gen(function* () {
      const service = yield* ThreadSummaryService.ThreadSummaryService;
      return yield* body({
        calls,
        providers,
        write: (threadId) =>
          service.write(threadId, { mode: "update" }).pipe(Effect.withTracer(tracer)),
        passEnded: Queue.take(ended),
      });
    }).pipe(Effect.provide(layer));
  });

const turnOrdinals = (call: ModelCall) => call.input.turns.map((turn) => turn.ordinal);

it.effect("sends the runs after the cursor and moves the cursor to the last of them", () =>
  withService(({ calls, write, passEnded }) =>
    Effect.gen(function* () {
      const service = yield* ThreadSummaryService.ThreadSummaryService;
      const repository = yield* ThreadSummaries.ThreadSummaryRepository;
      const threadId = ThreadId.make("thread:cursor");
      yield* seed(threadId, [{ ordinal: 1 }, { ordinal: 2 }, { ordinal: 3 }, { ordinal: 4 }]);
      yield* repository.put(threadId, storedAt(2));

      assert.isTrue((yield* write(threadId)).started);
      const call = yield* Queue.take(calls);
      assert.deepStrictEqual(call.input.turns, [
        {
          ordinal: 3,
          messages: [
            { from: "user", text: "Question 3" },
            { from: "agent", text: "Answer 3" },
          ],
        },
        {
          ordinal: 4,
          messages: [
            { from: "user", text: "Question 4" },
            { from: "agent", text: "Answer 4" },
          ],
        },
      ]);
      assert.deepStrictEqual(call.input.previous, content("old"));
      assert.deepStrictEqual(call.input.modelSelection, LUNA);
      assert.deepStrictEqual(call.input.facts, {
        title: "Summary thread",
        projectTitle: "Acme",
        branch: null,
        pullRequests: [],
      });
      yield* Deferred.succeed(call.reply, content("new"));
      yield* passEnded;

      assert.deepStrictEqual(Option.getOrNull(yield* repository.get(threadId)), {
        ...content("new"),
        version: THREAD_SUMMARY_VERSION,
        writtenAt: EPOCH,
        modelSelection: LUNA,
        coveredThroughRunOrdinal: 4,
        rolledBackRunsCovered: 0,
      });
      const result = yield* service.get(threadId);
      assert.equal(result.turnsBehind, 0);
      assert.isNull(result.run);
    }),
  ),
);

it.effect("a write while one runs starts exactly one more update after it", () =>
  withService(({ calls, write, passEnded }) =>
    Effect.gen(function* () {
      const service = yield* ThreadSummaryService.ThreadSummaryService;
      const threadId = ThreadId.make("thread:rerun");
      yield* seed(threadId, [{ ordinal: 1 }, { ordinal: 2 }]);

      assert.isTrue((yield* write(threadId)).started);
      const first = yield* Queue.take(calls);
      assert.deepStrictEqual(turnOrdinals(first), [1, 2]);
      const second = yield* write(threadId);
      const third = yield* write(threadId);
      assert.deepStrictEqual([second.started, third.started], [false, false]);
      assert.deepStrictEqual(second.run, {
        _tag: "Running",
        startedAt: EPOCH,
        part: 1,
        parts: 1,
      });
      yield* addRuns(threadId, [{ ordinal: 3 }]);
      yield* Deferred.succeed(first.reply, content("first"));
      yield* passEnded;

      const rerun = yield* Queue.take(calls);
      assert.deepStrictEqual(turnOrdinals(rerun), [3]);
      assert.deepStrictEqual(rerun.input.previous, content("first"));
      yield* Deferred.succeed(rerun.reply, content("second"));
      yield* passEnded;
      assert.equal(yield* Queue.size(calls), 0);
      assert.isNull((yield* service.get(threadId)).run);
    }),
  ),
);

it.effect("starts over when a covered run is now rolled back", () =>
  withService(({ calls, write, passEnded }) =>
    Effect.gen(function* () {
      const repository = yield* ThreadSummaries.ThreadSummaryRepository;
      const threadId = ThreadId.make("thread:rollback");
      yield* seed(threadId, [{ ordinal: 1 }, { ordinal: 2 }, { ordinal: 3 }, { ordinal: 4 }]);
      yield* repository.put(threadId, storedAt(3));
      yield* setRunStatus(threadId, 3, "rolled_back");

      yield* write(threadId);
      const call = yield* Queue.take(calls);
      assert.isNull(call.input.previous);
      assert.deepStrictEqual(turnOrdinals(call), [1, 2, 4]);
      yield* Deferred.succeed(call.reply, content("rebuilt"));
      yield* passEnded;
      const stored = Option.getOrNull(yield* repository.get(threadId));
      assert.deepStrictEqual(
        [stored?.coveredThroughRunOrdinal, stored?.rolledBackRunsCovered],
        [4, 1],
      );
    }),
  ),
);

it.effect("reads a summary stored in an older shape as none and writes it from the start", () =>
  withService(({ calls, write }) =>
    Effect.gen(function* () {
      const service = yield* ThreadSummaryService.ThreadSummaryService;
      const sql = yield* SqlClient.SqlClient;
      const threadId = ThreadId.make("thread:old-shape");
      yield* seed(threadId, [{ ordinal: 1 }, { ordinal: 2 }]);
      const old = '{"version":1,"happening":"old","coveredThroughRunOrdinal":2}';
      yield* sql`INSERT INTO thread_summaries (thread_id, summary_json) VALUES (${threadId}, ${old})`;

      const result = yield* service.get(threadId);
      assert.deepStrictEqual([result.summary, result.turnsBehind], [null, 2]);
      yield* write(threadId);
      const call = yield* Queue.take(calls);
      assert.isNull(call.input.previous);
      assert.deepStrictEqual(turnOrdinals(call), [1, 2]);
    }),
  ),
);

it.effect("pauses at an exhausted window, refuses when off, and stops between parts", () =>
  withService(({ calls, providers, write, passEnded }) =>
    Effect.gen(function* () {
      const service = yield* ThreadSummaryService.ThreadSummaryService;
      const repository = yield* ThreadSummaries.ThreadSummaryRepository;
      const serverSettings = yield* ServerSettings.ServerSettingsService;

      const paused = ThreadId.make("thread:paused");
      yield* seed(paused, [{ ordinal: 1 }]);
      const exhausted: ServerProvider = {
        instanceId: LUNA.instanceId,
        driver: ProviderDriverKind.make("codex"),
        enabled: true,
        installed: true,
        status: "ready",
        version: null,
        auth: { status: "authenticated" },
        checkedAt: EPOCH,
        models: [],
        slashCommands: [],
        skills: [],
        usageLimits: {
          checkedAt: EPOCH,
          windows: [
            {
              id: "primary",
              kind: "session",
              label: "Session",
              usedPercent: 100,
              resetsAt: "2030-01-01T00:00:00.000Z",
            },
          ],
        },
      };
      yield* Ref.set(providers, [exhausted]);
      yield* write(paused);
      yield* passEnded;
      assert.deepStrictEqual((yield* service.get(paused)).run, {
        _tag: "Paused",
        pausedAt: EPOCH,
        resumesAt: "2030-01-01T00:00:00.000Z",
        detail: "The summary model reached its usage limit.",
      });
      assert.equal(yield* Queue.size(calls), 0);

      yield* Ref.set(providers, []);
      yield* serverSettings.updateSettings({ threadSummariesEnabled: false });
      const refused = yield* Effect.flip(write(ThreadId.make("thread:off")));
      assert.equal(refused.detail, "Thread summaries are off. Turn them on in Settings → Labs.");

      yield* serverSettings.updateSettings({ threadSummariesEnabled: true });
      const parts = ThreadId.make("thread:off-between-parts");
      yield* seed(parts, [
        { ordinal: 1, question: "a".repeat(50_000) },
        { ordinal: 2, question: "b".repeat(50_000) },
      ]);
      yield* write(parts);
      const first = yield* Queue.take(calls);
      assert.deepStrictEqual(turnOrdinals(first), [1]);
      yield* serverSettings.updateSettings({ threadSummariesEnabled: false });
      yield* Deferred.succeed(first.reply, content("part one"));
      yield* passEnded;
      assert.equal(yield* Queue.size(calls), 0);
      assert.equal(Option.getOrNull(yield* repository.get(parts))?.coveredThroughRunOrdinal, 1);
      assert.isNull((yield* service.get(parts)).run);
    }),
  ),
);

it.effect("keeps the first part when the second fails, and resumes from there", () =>
  withService(({ calls, write, passEnded }) =>
    Effect.gen(function* () {
      const service = yield* ThreadSummaryService.ThreadSummaryService;
      const repository = yield* ThreadSummaries.ThreadSummaryRepository;
      const threadId = ThreadId.make("thread:parts");
      yield* seed(threadId, [
        { ordinal: 1, question: "a".repeat(50_000) },
        { ordinal: 2, question: "b".repeat(50_000) },
        { ordinal: 3, question: "c".repeat(50_000) },
      ]);

      yield* write(threadId);
      const first = yield* Queue.take(calls);
      assert.deepStrictEqual(turnOrdinals(first), [1]);
      assert.isNull(first.input.previous);
      yield* Deferred.succeed(first.reply, content("part one"));
      const second = yield* Queue.take(calls);
      assert.deepStrictEqual(turnOrdinals(second), [2]);
      yield* Deferred.fail(
        second.reply,
        new TextGenerationError({ operation: "generateThreadSummary", detail: "model down" }),
      );
      yield* passEnded;
      assert.equal(Option.getOrNull(yield* repository.get(threadId))?.coveredThroughRunOrdinal, 1);
      assert.deepStrictEqual((yield* service.get(threadId)).run, {
        _tag: "Failed",
        failedAt: EPOCH,
        detail: "model down",
      });

      yield* write(threadId);
      const resumed = yield* Queue.take(calls);
      assert.deepStrictEqual(turnOrdinals(resumed), [2]);
      assert.deepStrictEqual(resumed.input.previous, content("part one"));
    }),
  ),
);

it.effect("calls no model and keeps writtenAt when no run is new", () =>
  withService(({ calls, write, passEnded }) =>
    Effect.gen(function* () {
      const repository = yield* ThreadSummaries.ThreadSummaryRepository;
      const threadId = ThreadId.make("thread:nothing-new");
      yield* seed(threadId, [{ ordinal: 1 }, { ordinal: 2 }, { ordinal: 3 }, { ordinal: 4 }]);
      yield* repository.put(threadId, storedAt(4));

      yield* write(threadId);
      yield* passEnded;
      assert.equal(yield* Queue.size(calls), 0);
      assert.deepStrictEqual(Option.getOrNull(yield* repository.get(threadId)), storedAt(4));
    }),
  ),
);

it.effect("forget during a model call deletes the summary and nothing writes it back", () =>
  withService(({ calls, write, passEnded }) =>
    Effect.gen(function* () {
      const service = yield* ThreadSummaryService.ThreadSummaryService;
      const repository = yield* ThreadSummaries.ThreadSummaryRepository;
      const threadId = ThreadId.make("thread:forget");
      yield* seed(threadId, [{ ordinal: 1 }, { ordinal: 2 }, { ordinal: 3 }, { ordinal: 4 }]);
      yield* repository.put(threadId, storedAt(2));

      yield* write(threadId);
      const call = yield* Queue.take(calls);
      assert.isFalse((yield* write(threadId)).started);
      // Returns once the write's fiber has been interrupted.
      yield* service.forget(threadId);
      assert.isTrue(Option.isNone(yield* repository.get(threadId)));

      yield* Deferred.succeed(call.reply, content("late"));
      // A writer that survived `forget` would store "late" before its pass could end.
      yield* passEnded;
      assert.isTrue(Option.isNone(yield* repository.get(threadId)));
      assert.equal(yield* Queue.size(calls), 0);
      assert.isNull((yield* service.get(threadId)).run);
    }),
  ),
);
