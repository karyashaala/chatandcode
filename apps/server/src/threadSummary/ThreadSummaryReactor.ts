import { type ThreadId } from "@cctools/contracts/baseSchemas";
import {
  isDelegatedAppThread,
  isListedThreadLineage,
  type OrchestrationV2DomainEvent,
} from "@cctools/contracts/orchestrationV2";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as KeyedLock from "@cctools/shared/KeyedLock";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ThreadSummaryService from "./ThreadSummaryService.ts";

export class ThreadSummaryReactor extends Context.Service<
  ThreadSummaryReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly handle: (event: OrchestrationV2DomainEvent) => Effect.Effect<void>;
  }
>()("chatandcode/threadSummary/ThreadSummaryReactor") {}

const make = Effect.gen(function* () {
  const engine = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const settings = yield* ServerSettings.ServerSettingsService;
  const summaries = yield* ThreadSummaryService.ThreadSummaryService;

  // Per-event reactions do not need their own tracing span.
  const handle: ThreadSummaryReactor["Service"]["handle"] = Effect.fnUntraced(
    function* (event) {
      if (event.type === "thread.deleted") {
        yield* summaries.forget(event.payload.id);
        return;
      }
      if (
        event.type !== "run.updated" ||
        !["completed", "failed", "interrupted", "cancelled"].includes(event.payload.status)
      ) {
        return;
      }
      const currentSettings = yield* settings.getSettings;
      if (!currentSettings.threadSummariesEnabled) return;

      const thread = yield* projections.findThread(event.threadId);
      if (
        thread === null ||
        thread.deletedAt !== null ||
        thread.archivedAt !== null ||
        !isListedThreadLineage(thread.lineage) ||
        isDelegatedAppThread(thread)
      ) {
        return;
      }
      yield* summaries.write(event.threadId, { mode: "update" });
    },
    (effect, event) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("thread summary event handling failed", {
            threadId: event.threadId,
            cause,
          }),
        ),
      ),
  );

  const start: ThreadSummaryReactor["Service"]["start"] = Effect.fn("ThreadSummaryReactor.start")(
    function* () {
      const reactions = yield* KeyedLock.makeRunner<ThreadId>();
      yield* forkParked(
        Stream.runForEach(engine.streamDomainEvents, (event) =>
          event.type === "run.updated" || event.type === "thread.deleted"
            ? reactions.run(event.threadId, handle(event))
            : Effect.void,
        ).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("thread summary event stream failed", { cause }),
          ),
        ),
      );
    },
  );

  return ThreadSummaryReactor.of({ start, handle });
});

export const layer = Layer.effect(ThreadSummaryReactor, make);
