import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// Tasks claimed for threads, so the guarded writes after a restart still name the actor that holds them.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE task_assignments (
      thread_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      task_title TEXT NOT NULL,
      directory TEXT NOT NULL,
      source TEXT NOT NULL,
      actor TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      claimed_at TEXT NOT NULL,
      reference_written INTEGER NOT NULL,
      state TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
});
