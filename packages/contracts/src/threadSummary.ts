import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";

/** Raise it when the content's shape changes: the server ignores summaries of any other version. */
export const THREAD_SUMMARY_VERSION = 2;

export const ThreadSummaryContent = Schema.Struct({
  catchUp: Schema.String,
  needsYou: Schema.NullOr(
    Schema.Struct({
      question: Schema.String,
      options: Schema.Array(Schema.Struct({ label: Schema.String, meaning: Schema.String })),
      suggestion: Schema.NullOr(Schema.String),
    }),
  ),
  afterThat: Schema.NullOr(Schema.String),
  story: Schema.Array(Schema.String),
  decisions: Schema.Array(
    Schema.Struct({
      text: Schema.String,
      why: Schema.String,
      by: Schema.Literals(["you", "agent"]),
      runOrdinal: Schema.NullOr(Schema.Int),
    }),
  ),
  links: Schema.Array(Schema.Struct({ label: Schema.String, target: Schema.String })),
});
export type ThreadSummaryContent = typeof ThreadSummaryContent.Type;

export const ThreadSummary = Schema.Struct({
  ...ThreadSummaryContent.fields,
  version: PositiveInt,
  writtenAt: IsoDateTime,
  modelSelection: ModelSelection,
  coveredThroughRunOrdinal: NonNegativeInt,
  /** Runs at or below the cursor that were rolled back when this was written. */
  rolledBackRunsCovered: NonNegativeInt,
});
export type ThreadSummary = typeof ThreadSummary.Type;

export const ThreadSummaryRun = Schema.Union([
  Schema.TaggedStruct("Running", { startedAt: IsoDateTime, part: PositiveInt, parts: PositiveInt }),
  Schema.TaggedStruct("Failed", { failedAt: IsoDateTime, detail: TrimmedNonEmptyString }),
  Schema.TaggedStruct("Paused", {
    pausedAt: IsoDateTime,
    resumesAt: Schema.NullOr(IsoDateTime),
    detail: TrimmedNonEmptyString,
  }),
]);
export type ThreadSummaryRun = typeof ThreadSummaryRun.Type;

export const ThreadSummaryResult = Schema.Struct({
  summary: Schema.NullOr(ThreadSummary),
  run: Schema.NullOr(ThreadSummaryRun),
  turnsBehind: NonNegativeInt,
});
export type ThreadSummaryResult = typeof ThreadSummaryResult.Type;

export class ThreadSummaryError extends Schema.TaggedError<ThreadSummaryError>()(
  "ThreadSummaryError",
  { detail: TrimmedNonEmptyString, cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return this.detail;
  }
}
