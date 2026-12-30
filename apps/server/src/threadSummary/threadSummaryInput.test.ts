import { MessageId, RunId, ThreadId, TurnItemId } from "@cctools/contracts/baseSchemas";
import {
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
} from "@cctools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@cctools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { summaryParts } from "./threadSummaryInput.ts";

const threadId = ThreadId.make("thread:summary-input");
const at = DateTime.makeUnsafe(0);

const run = (ordinal: number): OrchestrationV2Run => ({
  id: RunId.make(`run:${ordinal}`),
  threadId,
  ordinal,
  providerInstanceId: ProviderInstanceId.make("codex"),
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6-luna" },
  providerThreadId: null,
  userMessageId: MessageId.make(`message:${ordinal}`),
  rootNodeId: null,
  activeAttemptId: null,
  status: "completed",
  requestedAt: at,
  startedAt: at,
  completedAt: at,
  checkpointId: null,
  contextHandoffId: null,
});

const item = (
  ordinal: number,
  runId: RunId | null,
  fields:
    | { readonly type: "user_message"; readonly text: string; readonly agent?: true }
    | { readonly type: "assistant_message"; readonly text: string }
    | { readonly type: "error"; readonly message: string }
    | { readonly type: "command_execution" },
): OrchestrationV2TurnItem => {
  const base = {
    id: TurnItemId.make(`item:${ordinal}`),
    threadId,
    runId,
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
  };
  switch (fields.type) {
    case "user_message":
      return {
        ...base,
        type: "user_message",
        messageId: MessageId.make(`message:item:${ordinal}`),
        inputIntent: "turn_start",
        text: fields.text,
        attachments: [],
        ...(fields.agent
          ? { createdBy: "agent", creationSource: "mcp", senderThreadId: ThreadId.make("t") }
          : { createdBy: "user", creationSource: "web" }),
      };
    case "assistant_message":
      return {
        ...base,
        type: "assistant_message",
        messageId: MessageId.make(`message:item:${ordinal}`),
        text: fields.text,
        streaming: false,
      };
    case "error":
      return {
        ...base,
        type: "error",
        failure: { class: "provider_error", message: fields.message, code: null, retryable: null },
      };
    case "command_execution":
      return { ...base, type: "command_execution", input: "ls" };
  }
};

it("keeps each run's messages and last answer, makes runless items turn 0, splits big turns", () => {
  const [r1, r2] = [run(1), run(2)];
  const parts = summaryParts({
    runs: [r1, r2],
    attempts: [],
    newRuns: [r1, r2],
    items: [
      item(1, null, { type: "user_message", text: "Imported question" }),
      item(2, r1.id, { type: "user_message", text: "Start", agent: true }),
      item(3, r1.id, { type: "assistant_message", text: "first draft" }),
      item(4, r1.id, { type: "command_execution" }),
      item(5, r1.id, { type: "assistant_message", text: "final answer" }),
      item(6, r1.id, { type: "error", message: "boom" }),
      item(7, r2.id, { type: "user_message", text: "x".repeat(70_000) }),
    ],
  });
  expect(parts).toStrictEqual([
    [
      { ordinal: 0, messages: [{ from: "user", text: "Imported question" }] },
      {
        ordinal: 1,
        messages: [
          {
            from: "user",
            text: '[ChatAndCode: the agent in ChatAndCode thread "t" sent this message, not the user.]\n\nStart',
          },
          { from: "agent", text: "final answer" },
          { from: "error", text: "boom" },
        ],
      },
    ],
    [{ ordinal: 2, messages: [{ from: "user", text: "x".repeat(70_000) }] }],
  ]);
});
