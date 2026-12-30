import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";
import * as Struct from "effect/Struct";

import { type ThreadId } from "@cctools/contracts/baseSchemas";
import {
  THREAD_SUMMARY_VERSION,
  ThreadSummaryContent,
  ThreadSummaryError,
  type ThreadSummary,
  type ThreadSummaryResult,
  type ThreadSummaryRun,
} from "@cctools/contracts/threadSummary";
import { limitSection } from "@cctools/provider-core/server/textGenerationUtils";
import { resolveThreadSummaryModelSelection } from "@cctools/shared/serverSettings";
import { visibleThreadPullRequests } from "@cctools/shared/threadPullRequests";
import { exhaustedUsageWindow } from "@cctools/shared/usageLimits";

import { readInheritedHandoffItems } from "../orchestration-v2/ContextHandoffService.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadSummaries from "../persistence/ThreadSummaries.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import { runsAfter, SUMMARY_ITEM_TYPES, summaryParts } from "./threadSummaryInput.ts";

export class ThreadSummaryService extends Context.Service<
  ThreadSummaryService,
  {
    readonly get: (threadId: ThreadId) => Effect.Effect<ThreadSummaryResult, ThreadSummaryError>;
    readonly write: (
      threadId: ThreadId,
      input: { readonly mode: "update" | "rewrite" },
    ) => Effect.Effect<ThreadSummaryResult & { readonly started: boolean }, ThreadSummaryError>;
    readonly forget: (threadId: ThreadId) => Effect.Effect<void, ThreadSummaryError>;
  }
>()("chatandcode/threadSummary/ThreadSummaryService") {}

interface Entry {
  readonly run: ThreadSummaryRun;
  /** Present while a write owns the thread: its fiber, for `forget`, and the rerun flag. */
  readonly write?: { readonly fiber: Fiber.Fiber<void> | undefined; readonly rerun: boolean };
}

const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

const failWith = (detail: string) =>
  Effect.mapError((cause: unknown) => new ThreadSummaryError({ detail, cause }));

const failureDetail = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause);
  if (error instanceof Error && "detail" in error && typeof error.detail === "string") {
    const detail = error.detail.trim();
    if (detail.length > 0) return limitSection(detail, 500);
  }
  return "The thread summary could not be written.";
};

const make = Effect.gen(function* () {
  const projectionStore = yield* ProjectionStore.ProjectionStoreV2;
  const repository = yield* ThreadSummaries.ThreadSummaryRepository;
  const projects = yield* ProjectService.ProjectService;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const textGeneration = yield* TextGeneration.TextGeneration;
  const serviceScope = yield* Effect.scope;
  const entries = yield* Ref.make<ReadonlyMap<ThreadId, Entry>>(new Map());
  // Serializes claims, stores and forget, so a forgotten write can never store its summary.
  const ownership = yield* Semaphore.make(1);
  const modelCalls = yield* Semaphore.make(2);

  const readStored = (threadId: ThreadId) =>
    repository
      .get(threadId)
      .pipe(failWith("Could not read the stored summary."), Effect.map(Option.getOrNull));

  const readRecords = <K extends ProjectionStore.ProjectionRecordField>(
    threadId: ThreadId,
    fields: ReadonlyArray<K>,
    filter?: ProjectionStore.ProjectionRecordFilter,
  ) =>
    projectionStore
      .getThreadRecords(threadId, fields, filter)
      .pipe(failWith("Could not read this thread."));

  const readSettings = serverSettings.getSettings.pipe(
    failWith("Could not read the server settings."),
  );

  // A write's own transitions change only an entry it still owns, so they never revive a forgotten one.
  const updateOwned = (
    threadId: ThreadId,
    update: (entry: Entry, write: NonNullable<Entry["write"]>) => Entry,
  ) =>
    Ref.update(entries, (current) => {
      const entry = current.get(threadId);
      return entry?.write === undefined
        ? current
        : new Map(current).set(threadId, update(entry, entry.write));
    });

  /** Puts `summary`, or deletes the stored one when it is null. */
  const store = (threadId: ThreadId, summary: ThreadSummary | null) =>
    ownership.withPermits(1)(
      Effect.gen(function* () {
        if ((yield* Ref.get(entries)).get(threadId)?.write === undefined) return;
        // Re-read under the lock: summaries turned off while this waited keep the stored one.
        if (summary === null && !(yield* readSettings).threadSummariesEnabled) return;
        yield* (
          summary === null ? repository.delete(threadId) : repository.put(threadId, summary)
        ).pipe(failWith("Could not store the summary."));
      }),
    );

  const get: ThreadSummaryService["Service"]["get"] = Effect.fn("ThreadSummaryService.get")(
    function* (threadId) {
      const [summary, records, current] = yield* Effect.all(
        [readStored(threadId), readRecords(threadId, ["runs"]), Ref.get(entries)],
        { concurrency: "unbounded" },
      );
      return {
        summary,
        run: current.get(threadId)?.run ?? null,
        turnsBehind: runsAfter(records.runs, summary?.coveredThroughRunOrdinal ?? 0).filter(
          (run) => run.status !== "rolled_back",
        ).length,
      };
    },
  );

  // Null means done, nothing new, or stopped because the setting went off or the thread is deleted.
  const summarize = Effect.fn("ThreadSummaryService.summarize")(function* (
    threadId: ThreadId,
    mode: "update" | "rewrite",
    startedAt: string,
  ) {
    const [records, stored] = yield* Effect.all(
      [readRecords(threadId, ["runs", "attempts"]), readStored(threadId)],
      { concurrency: "unbounded" },
    );
    const thread = records.thread;
    if (thread.deletedAt !== null) return null;
    const project = Option.getOrNull(
      yield* projects
        .getShell(thread.projectId)
        .pipe(failWith("Could not read this thread's project.")),
    );
    if (project === null) {
      return yield* new ThreadSummaryError({ detail: "This thread's project no longer exists." });
    }
    const rolledBackThrough = (ordinal: number) =>
      records.runs.filter((run) => run.ordinal <= ordinal && run.status === "rolled_back").length;
    const fromScratch =
      stored === null ||
      mode === "rewrite" ||
      rolledBackThrough(stored.coveredThroughRunOrdinal) > stored.rolledBackRunsCovered;
    const previous = fromScratch ? null : stored;
    const newRuns = runsAfter(records.runs, previous?.coveredThroughRunOrdinal ?? 0);
    if (previous !== null && newRuns.length === 0) return null;

    const newRunIds = newRuns.map((run) => run.id);
    const { turnItems } = yield* readRecords(threadId, ["turnItems"], {
      turnItemRunIds: previous === null ? [...newRunIds, null] : newRunIds,
      turnItemTypes: SUMMARY_ITEM_TYPES,
    });
    const inherited =
      previous === null
        ? yield* readInheritedHandoffItems(projectionStore, thread).pipe(
            failWith("Could not read this fork's history."),
          )
        : [];
    const parts = summaryParts({
      runs: records.runs,
      attempts: records.attempts,
      newRuns,
      // Unread rows are old tool calls, which summaries leave out anyway.
      items: [...inherited.flatMap((item) => ("unread" in item ? [] : [item])), ...turnItems],
    });
    const last = newRuns.at(-1)?.ordinal ?? 0;
    if (parts.length === 0) {
      // An update moves the cursor past runs with nothing to read; a start-over that finds nothing
      // drops the stored summary rather than serve one of rolled-back work as current. Both wait
      // while summaries are off, which keeps stored ones.
      if (stored !== null && (yield* readSettings).threadSummariesEnabled) {
        yield* store(
          threadId,
          previous === null
            ? null
            : {
                ...previous,
                coveredThroughRunOrdinal: last,
                rolledBackRunsCovered: rolledBackThrough(last),
              },
        );
      }
      return null;
    }

    const facts = {
      title: thread.title,
      projectTitle: project.title,
      branch: thread.branch,
      pullRequests: visibleThreadPullRequests(thread.pullRequests ?? []).map((link) => link.url),
    };
    let summary = previous;
    for (const [index, turns] of parts.entries()) {
      // Checked once a model slot is free, so a pass that waited sees the current setting and window.
      const next: ThreadSummary | ThreadSummaryRun | null = yield* modelCalls.withPermits(1)(
        Effect.gen(function* () {
          const settings = yield* readSettings;
          if (!settings.threadSummariesEnabled) return null;
          const modelSelection = resolveThreadSummaryModelSelection(settings);
          const window = exhaustedUsageWindow(
            (yield* providerRegistry.getProviders).find(
              (provider) => provider.instanceId === modelSelection.instanceId,
            ),
            yield* Clock.currentTimeMillis,
            modelSelection.model,
          );
          if (window !== undefined) {
            return {
              _tag: "Paused",
              pausedAt: yield* nowIso,
              resumesAt: window.resetsAt ?? null,
              detail: "The summary model reached its usage limit.",
            } satisfies ThreadSummaryRun;
          }
          yield* updateOwned(threadId, (entry) => ({
            ...entry,
            run: { _tag: "Running", startedAt, part: index + 1, parts: parts.length },
          }));
          const generated = yield* textGeneration.generateThreadSummary({
            cwd: project.workspaceRoot,
            modelSelection,
            projectId: thread.projectId,
            facts,
            previous:
              summary === null
                ? null
                : Struct.pick(summary, Struct.keys(ThreadSummaryContent.fields)),
            turns,
          });
          const through = index === parts.length - 1 ? last : turns.at(-1)!.ordinal;
          return {
            ...generated,
            version: THREAD_SUMMARY_VERSION,
            writtenAt: yield* nowIso,
            modelSelection,
            coveredThroughRunOrdinal: through,
            rolledBackRunsCovered: rolledBackThrough(through),
          } satisfies ThreadSummary;
        }),
      );
      if (next === null || "_tag" in next) return next;
      summary = next;
      yield* store(threadId, summary);
    }
    return null;
  });

  // Traced so the span ends only after the pass recorded the thread's next state.
  // Returns the rerun's start time when a write arrived during the pass.
  const pass = Effect.fn("ThreadSummaryService.pass")(function* (
    threadId: ThreadId,
    mode: "update" | "rewrite",
    startedAt: string,
  ) {
    const exit = yield* Effect.exit(summarize(threadId, mode, startedAt));
    const interrupted = Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause);
    if (Exit.isFailure(exit) && !interrupted) {
      yield* Effect.logWarning("Thread summary failed", {
        threadId,
        cause: Cause.pretty(exit.cause),
      });
    }
    const now = yield* nowIso;
    const next: ThreadSummaryRun | null = Exit.isSuccess(exit)
      ? exit.value
      : interrupted
        ? null
        : { _tag: "Failed", failedAt: now, detail: failureDetail(exit.cause) };
    return yield* Ref.modify(
      entries,
      (current): readonly [string | undefined, ReadonlyMap<ThreadId, Entry>] => {
        const entry = current.get(threadId);
        if (entry?.write === undefined) return [undefined, current];
        const updated = new Map(current);
        if (entry.write.rerun && !interrupted) {
          updated.set(threadId, {
            run: { _tag: "Running", startedAt: now, part: 1, parts: 1 },
            write: { ...entry.write, rerun: false },
          });
          return [now, updated];
        }
        if (next === null) updated.delete(threadId);
        else updated.set(threadId, { run: next });
        return [undefined, updated];
      },
    );
  });

  const writeLoop = (
    threadId: ThreadId,
    mode: "update" | "rewrite",
    startedAt: string,
  ): Effect.Effect<void> =>
    pass(threadId, mode, startedAt).pipe(
      Effect.flatMap((rerunAt) =>
        rerunAt === undefined ? Effect.void : writeLoop(threadId, "update", rerunAt),
      ),
    );

  const write: ThreadSummaryService["Service"]["write"] = Effect.fn("ThreadSummaryService.write")(
    function* (threadId, { mode }) {
      const settings = yield* readSettings;
      if (!settings.threadSummariesEnabled) {
        return yield* new ThreadSummaryError({
          detail: "Thread summaries are off. Turn them on in Settings → Labs.",
        });
      }
      const current = yield* get(threadId);
      const startedAt = yield* nowIso;
      const started = yield* ownership.withPermits(1)(
        // Uninterruptible: a claimed entry must always hold its forked fiber for `forget`.
        Effect.uninterruptible(
          Effect.gen(function* () {
            const claimed = yield* Ref.modify(
              entries,
              (map): readonly [boolean, ReadonlyMap<ThreadId, Entry>] => {
                const entry = map.get(threadId);
                if (entry?.write !== undefined) {
                  return [
                    false,
                    new Map(map).set(threadId, {
                      ...entry,
                      write: { ...entry.write, rerun: true },
                    }),
                  ];
                }
                return [
                  true,
                  new Map(map).set(threadId, {
                    run: { _tag: "Running", startedAt, part: 1, parts: 1 },
                    write: { fiber: undefined, rerun: false },
                  }),
                ];
              },
            );
            if (!claimed) return false;
            const fiber = yield* writeLoop(threadId, mode, startedAt).pipe(
              Effect.forkIn(serviceScope),
            );
            yield* updateOwned(threadId, (entry, owner) => ({
              ...entry,
              write: { ...owner, fiber },
            }));
            return true;
          }),
        ),
      );
      return { ...current, run: (yield* Ref.get(entries)).get(threadId)?.run ?? null, started };
    },
  );

  const forget: ThreadSummaryService["Service"]["forget"] = Effect.fn(
    "ThreadSummaryService.forget",
  )(function* (threadId) {
    yield* ownership.withPermits(1)(
      Effect.gen(function* () {
        // Interrupt first, so a failed delete cannot leave the write running without its entry.
        // Uninterruptible, so an interrupted forget cannot leave the dead write's entry Running.
        yield* Effect.uninterruptible(
          Effect.gen(function* () {
            const fiber = (yield* Ref.get(entries)).get(threadId)?.write?.fiber;
            if (fiber !== undefined) yield* Fiber.interrupt(fiber);
            yield* Ref.update(entries, (current) => {
              const updated = new Map(current);
              updated.delete(threadId);
              return updated;
            });
          }),
        );
        yield* repository.delete(threadId).pipe(failWith("Could not delete the stored summary."));
      }),
    );
  });

  return ThreadSummaryService.of({ get, write, forget });
});

export const layer = Layer.effect(ThreadSummaryService, make);
