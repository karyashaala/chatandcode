import type {
  OrchestrationV2HistoricalMessage,
  OrchestrationV2Run,
  OrchestrationV2RunAttempt,
  OrchestrationV2TurnItem,
} from "@cctools/contracts/orchestrationV2";
import { historicalMessage, selectHistory } from "@cctools/provider-core/server/handoffBudget";
import type { ThreadSummaryGenerationInput } from "@cctools/provider-core/server/textGeneration";

import { visibleConversationItems } from "../orchestration-v2/ContextHandoffService.ts";
import { isTerminalRunStatus } from "../orchestration-v2/ThreadManagementService.ts";

const PART_CHARS = 60_000;

type Turn = ThreadSummaryGenerationInput["turns"][number];

export const SUMMARY_ITEM_TYPES = ["user_message", "assistant_message", "error"] as const;

/** Runs above `cursor`, oldest first, up to the first run that has not ended. */
export function runsAfter(runs: ReadonlyArray<OrchestrationV2Run>, cursor: number) {
  const after = runs
    .filter((run) => run.ordinal > cursor)
    .toSorted((a, b) => a.ordinal - b.ordinal);
  const open = after.findIndex((run) => !isTerminalRunStatus(run.status));
  return open === -1 ? after : after.slice(0, open);
}

const toMessage = (message: OrchestrationV2HistoricalMessage): Turn["messages"][number] => ({
  from: message.kind === "user_message" ? "user" : message.kind === "error" ? "error" : "agent",
  text: message.text,
});

/**
 * The turns a write sends, split into parts of at most 60,000 characters of message text, oldest
 * first. Items of `newRuns` become their run's turn; any other item is history (turn 0).
 */
export function summaryParts(input: {
  readonly runs: ReadonlyArray<OrchestrationV2Run>;
  readonly attempts: ReadonlyArray<OrchestrationV2RunAttempt>;
  readonly newRuns: ReadonlyArray<OrchestrationV2Run>;
  readonly items: ReadonlyArray<OrchestrationV2TurnItem>;
}): ReadonlyArray<ReadonlyArray<Turn>> {
  const ordinalOf = new Map(input.newRuns.map((run) => [run.id, run.ordinal]));
  const groups = new Map<number, Array<OrchestrationV2TurnItem>>([
    [0, []],
    ...input.newRuns.map((run) => [run.ordinal, []] as [number, Array<OrchestrationV2TurnItem>]),
  ]);
  for (const item of visibleConversationItems(input, input.items)) {
    if (!(SUMMARY_ITEM_TYPES as ReadonlyArray<string>).includes(item.type)) continue;
    groups.get(item.runId === null ? 0 : (ordinalOf.get(item.runId) ?? 0))!.push(item);
  }
  const turns: Array<Turn> = [];
  for (const [ordinal, items] of groups) {
    const lastAnswer = items.findLast((item) => item.type === "assistant_message");
    const history = items.flatMap((item) =>
      ordinal === 0 || item.type !== "assistant_message" || item === lastAnswer
        ? (historicalMessage(item) ?? [])
        : [],
    );
    const messages =
      ordinal === 0
        ? selectHistory({ messages: history, coverage: "", budget: PART_CHARS }).messages
        : history;
    if (messages.length > 0) turns.push({ ordinal, messages: messages.map(toMessage) });
  }
  const parts: Array<Array<Turn>> = [];
  let size = 0;
  for (const turn of turns) {
    const turnSize = turn.messages.reduce((total, message) => total + message.text.length, 0);
    const open = parts.at(-1);
    if (open !== undefined && size + turnSize <= PART_CHARS) {
      open.push(turn);
      size += turnSize;
    } else {
      parts.push([turn]);
      size = turnSize;
    }
  }
  return parts;
}
