import { WS_METHODS } from "@cctools/contracts/rpc";
import { ThreadSummaryResult } from "@cctools/contracts/threadSummary";
import * as Effect from "effect/Effect";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { persistQuery } from "./queryPersistence.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createThreadSummaryEnvironmentAtoms<R, ER>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, ER>,
) {
  const summary = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:threads:summary",
    persistence: persistQuery(ThreadSummaryResult),
    tag: WS_METHODS.threadsSummary,
    staleTimeMs: 60_000,
    // Polls only while a write runs, so its progress and its end show in an open tab.
    refreshIntervalMs: 5_000,
    isFinal: (result) => result.run?._tag !== "Running",
  });
  return {
    summary,
    writeSummary: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:threads:write-summary",
      tag: WS_METHODS.threadsWriteSummary,
      onSuccess: ({ environmentId, input }, registry) =>
        Effect.sync(() =>
          registry.refresh(summary({ environmentId, input: { threadId: input.threadId } })),
        ),
    }),
  };
}

type ThreadSummaryState =
  | { readonly _tag: "None" }
  | { readonly _tag: "Writing"; readonly part: number; readonly parts: number }
  | { readonly _tag: "Failed"; readonly detail: string }
  | { readonly _tag: "Paused"; readonly detail: string; readonly resumesAt: string | null }
  | { readonly _tag: "Ready" };

/**
 * What a summary tab shows, and whether it should start an `update` write. `opening` is true only
 * for the first look after the tab opens: a thread with nothing to summarize is asked once then.
 */
export function threadSummaryView(
  result: ThreadSummaryResult,
  { opening }: { readonly opening: boolean },
): {
  readonly state: ThreadSummaryState;
  readonly turnsBehind: number;
  readonly shouldWrite: boolean;
} {
  const { run, summary, turnsBehind } = result;
  const state: ThreadSummaryState =
    run === null
      ? { _tag: summary === null ? "None" : "Ready" }
      : run._tag === "Running"
        ? { _tag: "Writing", part: run.part, parts: run.parts }
        : run._tag === "Failed"
          ? { _tag: "Failed", detail: run.detail }
          : { _tag: "Paused", detail: run.detail, resumesAt: run.resumesAt };
  return {
    state,
    turnsBehind,
    shouldWrite: run === null && (turnsBehind > 0 || (summary === null && opening)),
  };
}
