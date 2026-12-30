import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE design_records (
      design_id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      slug TEXT NOT NULL,
      first_thread_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      deleted_at TEXT,
      UNIQUE (project_id, slug)
    )
  `;
  yield* sql`
    CREATE TABLE design_versions (
      design_id TEXT NOT NULL REFERENCES design_records(design_id),
      version INTEGER NOT NULL,
      content_hash TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      published_at TEXT NOT NULL,
      PRIMARY KEY (design_id, version)
    )
  `;
});
