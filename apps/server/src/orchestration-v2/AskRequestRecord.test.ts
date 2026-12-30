import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EventId,
  MessageId,
  ProjectId,
  RuntimeRequestId,
  ThreadId,
} from "@cctools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@cctools/contracts/providerInstance";
import type * as ProviderAdapter from "@cctools/provider-core/server/ProviderAdapter";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";
import * as EventSink from "./EventSink.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";

const instanceId = ProviderInstanceId.make("codex");
const adapter = {
  instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("No provider process needed for ask cards"),
} as ProviderAdapter.ProviderAdapter["Service"];
const layerTest = ProviderReplayHarness.layerWithRegistry(
  { name: "ask-request-record" },
  ProviderAdapterRegistry.layerFromAdapters([adapter]),
  { runEffectWorker: false },
);

const threadId = ThreadId.make("thread:ask");
const startTurn = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  yield* orchestrator.dispatch({
    type: "thread.create",
    commandId: CommandId.make("create:ask"),
    threadId,
    projectId: ProjectId.make("project:ask"),
    title: "Preview",
    modelSelection: { instanceId, model: "gpt-5.1-codex" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    createdBy: "user",
    creationSource: "web",
  });
  yield* orchestrator.dispatch({
    type: "message.dispatch",
    commandId: CommandId.make("start:ask"),
    threadId,
    messageId: MessageId.make("message:ask"),
    text: "Start the preview",
    attachments: [],
    dispatchMode: { type: "start_immediately" },
    createdBy: "user",
    creationSource: "web",
  });
  const run = (yield* orchestrator.getThreadProjection(threadId)).runs[0]!;
  const record = (id: string, when: "now" | "later" | "optional") =>
    orchestrator.dispatch({
      type: "ask_request.record",
      commandId: CommandId.make(`record:${id}`),
      threadId,
      runId: run.id,
      nodeId: run.rootNodeId!,
      requestId: RuntimeRequestId.make(id),
      when,
      title: "Stop the preview?",
      progress: { at: 1, of: 2 },
      questions: [
        {
          id: "ask",
          card: "buttons",
          header: "Preview",
          question: "Stop the preview?",
          options: [{ label: "Stop", description: "Stop", value: "Stop" }],
        },
      ],
    });
  return { orchestrator, run, record };
});

it.effect("records a message question and replaces only the open card with the same timing", () =>
  Effect.gen(function* () {
    const { orchestrator, run, record } = yield* startTurn;
    yield* record("first", "now");
    const first = yield* orchestrator.getThreadProjection(threadId);
    const request = first.runtimeRequests[0]!;
    const firstId = RuntimeRequestId.make("first");
    assert.deepInclude(request, {
      id: firstId,
      kind: "user_input",
      status: "pending",
      responseCapability: { type: "message" },
      nativeRequestRef: null,
      when: "now",
    });
    assert.include(
      first.nodes.find((node) => node.id === request.nodeId),
      {
        kind: "user_input_request",
        parentNodeId: run.rootNodeId,
        status: "waiting",
        countsForRun: false,
        runtimeRequestId: firstId,
      },
    );
    assert.deepInclude(
      first.turnItems.find((item) => item.type === "user_input_request"),
      {
        nodeId: request.nodeId,
        requestId: firstId,
        title: "Stop the preview?",
        progress: { at: 1, of: 2 },
        responseMode: "message",
        status: "waiting",
      },
    );

    const events = yield* EventSink.EventSinkV2;
    const { when: _, ...provider } = request;
    yield* events.write({
      events: [
        {
          id: EventId.make("event:provider"),
          type: "runtime-request.updated",
          threadId,
          occurredAt: yield* DateTime.now,
          payload: { ...provider, id: RuntimeRequestId.make("provider"), nodeId: run.rootNodeId! },
        },
      ],
    });
    yield* record("later", "later");
    yield* record("second", "now");
    const after = yield* orchestrator.getThreadProjection(threadId);
    assert.deepEqual(after.messages, first.messages);
    assert.include(
      after.runtimeRequests.find((item) => item.id === "first"),
      {
        status: "resolved",
        decision: "cancel",
      },
    );
    assert.sameMembers(
      after.runtimeRequests.filter((item) => item.status === "pending").map((item) => item.id),
      ["provider", "later", "second"],
    );
  }).pipe(Effect.provide(layerTest)),
);

it.effect("a user message dismisses an optional card unless it answers that card", () =>
  Effect.gen(function* () {
    const { orchestrator, record } = yield* startTurn;
    yield* record("ignored", "optional");
    yield* orchestrator.dispatch({
      type: "message.dispatch",
      commandId: CommandId.make("send"),
      threadId,
      messageId: MessageId.make("message:send"),
      text: "Continue",
      attachments: [],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "user",
      creationSource: "web",
    });
    const sent = yield* orchestrator.getThreadProjection(threadId);
    assert.include(sent.runtimeRequests[0], { status: "resolved", decision: "cancel" });
    yield* record("answered", "optional");
    yield* orchestrator.dispatch({
      type: "runtime-request.respond",
      commandId: CommandId.make("answer"),
      threadId,
      requestId: RuntimeRequestId.make("answered"),
      answers: { ask: "Stop" },
    });
    const after = yield* orchestrator.getThreadProjection(threadId);
    assert.deepInclude(
      after.runtimeRequests.find((item) => item.id === "answered"),
      {
        status: "resolved",
        answers: { ask: "Stop" },
      },
    );
    assert.deepEqual(
      after.messages
        .filter((message) => message.id === "async-answer:answered")
        .map((message) => message.text),
      ["Stop the preview?\nStop"],
    );
  }).pipe(Effect.provide(layerTest)),
);
