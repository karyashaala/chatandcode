import { ProviderInstanceId } from "@cctools/contracts/providerInstance";
import { type ThreadSummary, type ThreadSummaryResult } from "@cctools/contracts/threadSummary";
import { describe, expect, it } from "vite-plus/test";

import { threadSummaryView } from "./threadSummary.ts";

const summary: ThreadSummary = {
  catchUp: "The merge is done.",
  needsYou: null,
  afterThat: null,
  story: [],
  decisions: [],
  links: [],
  version: 2,
  writtenAt: "2026-12-20T10:00:00.000Z",
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-6.3-luna" },
  coveredThroughRunOrdinal: 4,
  rolledBackRunsCovered: 0,
};

describe("threadSummaryView", () => {
  it.each<{
    name: string;
    result: ThreadSummaryResult;
    opening: boolean;
    expected: ReturnType<typeof threadSummaryView>;
  }>([
    {
      name: "none on opening starts a write",
      result: { summary: null, run: null, turnsBehind: 0 },
      opening: true,
      expected: { state: { _tag: "None" }, turnsBehind: 0, shouldWrite: true },
    },
    {
      name: "none after opening does not",
      result: { summary: null, run: null, turnsBehind: 0 },
      opening: false,
      expected: { state: { _tag: "None" }, turnsBehind: 0, shouldWrite: false },
    },
    {
      name: "writing does not",
      result: {
        summary: null,
        run: { _tag: "Running", startedAt: "2026-12-20T10:01:00.000Z", part: 2, parts: 3 },
        turnsBehind: 5,
      },
      opening: true,
      expected: {
        state: { _tag: "Writing", part: 2, parts: 3 },
        turnsBehind: 5,
        shouldWrite: false,
      },
    },
    {
      name: "failed does not",
      result: {
        summary,
        run: { _tag: "Failed", failedAt: "2026-12-20T10:02:00.000Z", detail: "Model refused." },
        turnsBehind: 2,
      },
      opening: true,
      expected: {
        state: { _tag: "Failed", detail: "Model refused." },
        turnsBehind: 2,
        shouldWrite: false,
      },
    },
    {
      name: "paused does not",
      result: {
        summary: null,
        run: {
          _tag: "Paused",
          pausedAt: "2026-12-20T10:03:00.000Z",
          resumesAt: "2026-12-20T15:00:00.000Z",
          detail: "Usage limit reached.",
        },
        turnsBehind: 1,
      },
      opening: true,
      expected: {
        state: {
          _tag: "Paused",
          detail: "Usage limit reached.",
          resumesAt: "2026-12-20T15:00:00.000Z",
        },
        turnsBehind: 1,
        shouldWrite: false,
      },
    },
    {
      name: "ready and current does not",
      result: { summary, run: null, turnsBehind: 0 },
      opening: true,
      expected: { state: { _tag: "Ready" }, turnsBehind: 0, shouldWrite: false },
    },
    {
      name: "ready and behind starts a write",
      result: { summary, run: null, turnsBehind: 3 },
      opening: false,
      expected: { state: { _tag: "Ready" }, turnsBehind: 3, shouldWrite: true },
    },
  ])("$name", ({ result, opening, expected }) => {
    expect(threadSummaryView(result, { opening })).toEqual(expected);
  });
});
