import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// The shell reads which surface the active run drove on every update; reading that from tool
// payloads parsed whole outputs each time. Keep the column in step with ProjectionStore's writes.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    ALTER TABLE orchestration_v2_projection_turn_items
    ADD COLUMN tool_surface TEXT
  `;
  yield* sql`
    UPDATE orchestration_v2_projection_turn_items
    SET tool_surface = json_extract(payload_json, '$.toolSurface')
    WHERE type = 'dynamic_tool' AND payload_json LIKE '%"toolSurface"%'
  `;
  yield* sql`
    CREATE INDEX orchestration_v2_projection_turn_items_tool_surface_idx
    ON orchestration_v2_projection_turn_items(thread_id, run_id, tool_surface)
    WHERE tool_surface IS NOT NULL
  `;
});
