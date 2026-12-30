import * as Context from "effect/Context";
import * as NodeSqliteClient from "@cctools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { ThreadId } from "@cctools/contracts/baseSchemas";
import { THREAD_SUMMARY_VERSION, ThreadSummary } from "@cctools/contracts/threadSummary";

import {
  toPersistenceDecodeError,
  toPersistenceSqlError,
  type ThreadSummaryRepositoryError,
} from "./Errors.ts";

const SummaryRow = Schema.Struct({
  summary: Schema.fromJsonString(ThreadSummary),
});

export class ThreadSummaryRepository extends Context.Service<
  ThreadSummaryRepository,
  {
    /** None for a summary of another version, whose shape no longer decodes. */
    readonly get: (
      threadId: ThreadId,
    ) => Effect.Effect<Option.Option<ThreadSummary>, ThreadSummaryRepositoryError>;
    readonly put: (
      threadId: ThreadId,
      summary: ThreadSummary,
    ) => Effect.Effect<void, ThreadSummaryRepositoryError>;
    readonly delete: (threadId: ThreadId) => Effect.Effect<void, ThreadSummaryRepositoryError>;
  }
>()("chatandcode/persistence/ThreadSummaries/ThreadSummaryRepository") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const findSummary = SqlSchema.findOneOption({
    Request: ThreadId,
    Result: SummaryRow,
    execute: (threadId) =>
      sql`
        SELECT summary_json AS "summary"
        FROM thread_summaries
        WHERE thread_id = ${threadId}
          AND json_extract(summary_json, '$.version') = ${THREAD_SUMMARY_VERSION}
      `,
  });
  const encodeSummary = Schema.encodeEffect(Schema.fromJsonString(ThreadSummary));

  return ThreadSummaryRepository.of({
    get: Effect.fn("ThreadSummaryRepository.get")(function (threadId) {
      return findSummary(threadId).pipe(
        NodeSqliteClient.readOnly,
        Effect.map(Option.map((row) => row.summary)),
        Effect.mapError((cause) =>
          Schema.isSchemaError(cause)
            ? toPersistenceDecodeError("ThreadSummary")(cause)
            : toPersistenceSqlError("getThreadSummary")(cause),
        ),
      );
    }),
    put: Effect.fn("ThreadSummaryRepository.put")(function (threadId, summary) {
      return encodeSummary(summary).pipe(
        Effect.mapError(toPersistenceDecodeError("ThreadSummary")),
        Effect.flatMap((summaryJson) =>
          sql`
            INSERT INTO thread_summaries (thread_id, summary_json)
            VALUES (${threadId}, ${summaryJson})
            ON CONFLICT (thread_id) DO UPDATE SET summary_json = excluded.summary_json
          `.pipe(Effect.mapError(toPersistenceSqlError("putThreadSummary"))),
        ),
        Effect.asVoid,
      );
    }),
    delete: Effect.fn("ThreadSummaryRepository.delete")(function (threadId) {
      return sql`DELETE FROM thread_summaries WHERE thread_id = ${threadId}`.pipe(
        Effect.mapError(toPersistenceSqlError("deleteThreadSummary")),
        Effect.asVoid,
      );
    }),
  });
});

export const layer = Layer.effect(ThreadSummaryRepository, make);
