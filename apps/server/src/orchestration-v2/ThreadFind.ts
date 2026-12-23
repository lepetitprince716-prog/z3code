import {
  OrchestrationV2TurnItemJson,
  type OrchestrationV2ProjectedTurnItem,
  OrchestrationV2SearchThreadInput,
  type OrchestrationV2SearchThreadResult,
  type OrchestrationV2TurnItem,
  type RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import { relativeFolderPath, repositoryFilePath } from "@t3tools/shared/path";
import {
  threadFindChangedFileText,
  threadFindStepText,
  type ThreadFindStep,
} from "@t3tools/shared/threadFindSteps";
import { searchableMessageSegments, searchablePlanSegments } from "@t3tools/shared/threadFindText";
import { countThreadSearchOccurrences } from "@t3tools/shared/threadSearch";
import { commandIndicatesFailure } from "@t3tools/shared/toolOutput";
import * as Cache from "effect/Cache";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as RcRef from "effect/RcRef";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as SqlClient from "effect/sql/SqlClient";
import {
  ProjectionStoreReadError,
  ProjectionStoreThreadNotFoundError,
  type ProjectionStoreV2Error,
} from "./ProjectionStore.ts";
import { WORKSPACE_PREPARATION_INPUT } from "./threadHistoryPaging.ts";
import { MAX_WIRE_CHECKPOINT_FILES } from "./WireProjection.ts";

interface FindRow {
  readonly position: number;
  readonly visibility: OrchestrationV2ProjectedTurnItem["visibility"];
  readonly sourceThreadId: ThreadId;
  readonly sourceItemId: TurnItemId;
}
interface FindPayload extends FindRow {
  readonly payload: string;
  readonly entryId: string;
  readonly runId: OrchestrationV2TurnItem["runId"];
  readonly type: OrchestrationV2TurnItem["type"];
  /** An answer lists its turn's changed files; a message sent on the side does not. */
  readonly answers: boolean;
}
interface FindDocument extends FindRow {
  readonly entryId: string;
  readonly runId: OrchestrationV2TurnItem["runId"];
  readonly count: number;
}
interface RenderedDocument extends Omit<FindDocument, "count"> {
  readonly segments: readonly string[];
  readonly sourceLength: number;
}
type CompletedScans = Map<
  string,
  {
    sequence: number;
    documents: readonly FindDocument[];
    sourceThreadIds: readonly ThreadId[];
  }
>;
// Segments may retain slices of their source text, so the budget includes both.
interface RenderedSnapshot {
  current:
    | {
        key: string;
        sequence: number;
        documents: readonly RenderedDocument[];
        sourceThreadIds: readonly ThreadId[];
      }
    | undefined;
}
class TextKey extends Data.Class<{
  text: string;
  role: "user" | "assistant" | "plan";
  streaming: boolean;
  hasContext: boolean;
  cwd: string | undefined;
  skills: NonNullable<OrchestrationV2SearchThreadInput["skills"]>;
  theme: OrchestrationV2SearchThreadInput["theme"];
}> {}

function textKey(
  item: OrchestrationV2TurnItem,
  cwd: string | undefined,
  skills: TextKey["skills"],
  theme: TextKey["theme"],
) {
  return new TextKey({
    text:
      item.type === "proposed_plan"
        ? item.markdown
        : item.type === "user_message" || item.type === "assistant_message"
          ? item.text
          : "",
    role:
      item.type === "proposed_plan" ? "plan" : item.type === "user_message" ? "user" : "assistant",
    streaming: item.type === "assistant_message" && item.streaming,
    hasContext: item.type === "user_message" && item.context !== undefined,
    cwd,
    skills,
    theme,
  });
}

function parseText(key: TextKey): readonly string[] {
  return key.role === "plan"
    ? searchablePlanSegments(key.text, key.cwd, key.theme)
    : (searchableMessageSegments(
        {
          role: key.role,
          text: key.text,
          streaming: key.streaming,
          context: key.hasContext ? { version: 1, records: [] } : undefined,
        },
        key.cwd,
        key.skills,
        key.theme,
      ) ?? []);
}

function documentFor(row: OrchestrationV2ProjectedTurnItem, count: number): FindDocument {
  return {
    position: row.position,
    visibility: row.visibility,
    sourceThreadId: row.sourceThreadId,
    sourceItemId: row.sourceItemId,
    entryId:
      row.item.type === "user_message" || row.item.type === "assistant_message"
        ? row.item.messageId
        : row.item.id,
    runId: row.item.runId,
    count,
  };
}

function countSegments(segments: readonly string[], query: string) {
  return segments.reduce((sum, text) => sum + countThreadSearchOccurrences(text, query), 0);
}

function selectMatch(
  documents: readonly FindDocument[],
  input: Pick<OrchestrationV2SearchThreadInput, "index" | "start" | "offset">,
) {
  const totalMatches = documents.reduce((sum, doc) => sum + doc.count, 0);
  let requestedIndex = input.index ?? 0;
  if (input.index === undefined && input.start) {
    const startIndex = documents.findIndex((doc) => doc.entryId === input.start?.entryId);
    if (startIndex >= 0) {
      requestedIndex =
        documents.slice(0, startIndex).reduce((sum, doc) => sum + doc.count, 0) +
        Math.min(input.start.occurrence, documents[startIndex]!.count);
      if (requestedIndex >= totalMatches) requestedIndex = 0;
    }
  }
  const activeIndex =
    input.index === undefined && totalMatches > 0
      ? (((requestedIndex + (input.offset ?? 0)) % totalMatches) + totalMatches) % totalMatches
      : Math.min(requestedIndex, Math.max(0, totalMatches - 1));
  let occurrence = activeIndex;
  for (const document of documents) {
    if (occurrence < document.count) return { totalMatches, activeIndex, document, occurrence };
    occurrence -= document.count;
  }
  return { totalMatches, activeIndex, document: null, occurrence: 0 };
}

function resultForSelection(
  selected: ReturnType<typeof selectMatch>,
  documents: readonly FindDocument[],
  snapshotSequence: number,
): OrchestrationV2SearchThreadResult {
  let startIndex = 0;
  const entries = documents.flatMap(({ entryId, runId, count }) => {
    const entry = { entryId, runId, count, startIndex };
    startIndex += count;
    return count > 0 ? [entry] : [];
  });
  const selectedEntry = entries.findIndex((entry) => entry.entryId === selected.document?.entryId);
  const navigation =
    entries.length <= 17
      ? entries
      : Array.from(
          { length: 17 },
          (_, i) => entries[(selectedEntry + i - 8 + entries.length) % entries.length]!,
        );
  return {
    snapshotSequence,
    totalMatches: selected.totalMatches,
    activeIndex: selected.activeIndex,
    navigation,
    match:
      selected.document === null
        ? null
        : {
            entryId: selected.document.entryId,
            runId: selected.document.runId,
            occurrence: selected.occurrence,
          },
  };
}

export const makeThreadFind = Effect.fn("makeThreadFind")(function* (
  readIndex: (threadId: ThreadId) => Effect.Effect<
    readonly (Omit<FindRow, "position"> & {
      readonly item: Pick<OrchestrationV2TurnItem, "type" | "runId">;
    })[],
    ProjectionStoreV2Error
  >,
) {
  const sql = yield* SqlClient.SqlClient;
  const encodeCacheKey = Schema.encodeEffect(
    Schema.fromJsonString(
      Schema.Struct({
        threadId: ThreadId,
        cwd: Schema.optional(Schema.String),
        query: Schema.optional(Schema.String),
        skills: OrchestrationV2SearchThreadInput.fields.skills,
        theme: OrchestrationV2SearchThreadInput.fields.theme,
        toolCallVisibility: OrchestrationV2SearchThreadInput.fields.toolCallVisibility,
      }),
    ),
  );
  const encodeThreadIds = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(ThreadId)));
  const encodeSources = Schema.encodeEffect(
    Schema.fromJsonString(Schema.Array(Schema.Struct({ threadId: ThreadId, id: TurnItemId }))),
  );
  const decodeItem = Schema.decodeUnknownEffect(Schema.fromJsonString(OrchestrationV2TurnItemJson));
  const decodeToolInput = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
  const isSnapshotError = Schema.is(
    Schema.Union([ProjectionStoreReadError, ProjectionStoreThreadNotFoundError]),
  );
  const load = Effect.fn("ThreadFind.load")(function* (
    threadId: ThreadId,
    rows: readonly FindRow[],
  ) {
    if (rows.length === 0) return [];
    const sources = yield* encodeSources(
      rows.map((row) => ({ threadId: row.sourceThreadId, id: row.sourceItemId })),
    ).pipe(Effect.mapError((cause) => new ProjectionStoreReadError({ threadId, cause })));
    const payloads = yield* sql<{
      thread_id: string;
      turn_item_id: string;
      payload_json: string;
      entry_id: string;
      run_id: OrchestrationV2TurnItem["runId"];
      item_type: OrchestrationV2TurnItem["type"];
      answers: number;
    }>`
      SELECT item.thread_id, item.turn_item_id, item.payload_json,
        COALESCE(json_extract(item.payload_json, '$.messageId'), item.turn_item_id) AS entry_id,
        json_extract(item.payload_json, '$.runId') AS run_id,
        json_extract(item.payload_json, '$.type') AS item_type,
        item.type = 'assistant_message'
          AND json_extract(item.payload_json, '$.delivery') IS NOT 'async'
          AND NOT (item.status = 'cancelled' AND json_extract(item.payload_json, '$.text') = '')
          AS answers
      FROM orchestration_v2_projection_turn_items AS item
      JOIN json_each(${sources}) AS wanted
        ON item.thread_id = json_extract(wanted.value, '$.threadId')
          AND item.turn_item_id = json_extract(wanted.value, '$.id')
    `.pipe(Effect.mapError((cause) => new ProjectionStoreReadError({ threadId, cause })));
    const byThread = new Map<string, Map<string, (typeof payloads)[number]>>();
    for (const row of payloads) {
      let items = byThread.get(row.thread_id);
      if (!items) byThread.set(row.thread_id, (items = new Map()));
      items.set(row.turn_item_id, row);
    }
    return yield* Effect.forEach(rows, (row) => {
      const payload = byThread.get(row.sourceThreadId)?.get(row.sourceItemId);
      return payload === undefined
        ? Effect.fail(new ProjectionStoreReadError({ threadId }))
        : Effect.succeed({
            ...row,
            payload: payload.payload_json,
            entryId: payload.entry_id,
            runId: payload.run_id,
            type: payload.item_type,
            answers: payload.answers === 1,
          });
    });
  });
  // Read apart from the messages: a step's row can hold megabytes of output, and find needs one
  // short value of it.
  const loadSteps = Effect.fn("ThreadFind.loadSteps")(function* (
    rows: readonly (FindRow & { readonly item: Pick<OrchestrationV2TurnItem, "type" | "runId"> })[],
    sourceThreadIds: readonly ThreadId[],
    cwd: string | undefined,
    visibility: "showAll" | "hideSuccessful",
  ) {
    const steps = yield* sql<{
      turn_item_id: string;
      type: ThreadFindStep["type"];
      status: OrchestrationV2TurnItem["status"];
      value: string;
      tool_name: string | null;
      exit_code: number | null;
      output: string | null;
    }>`
      -- A step that waits for permission, or was refused it, gives its place to the request.
      WITH held_nodes(node_id) AS (
        SELECT node.parent_node_id
        FROM orchestration_v2_projection_runtime_requests AS request
        JOIN orchestration_v2_projection_nodes AS node ON node.node_id = request.node_id
        WHERE request.thread_id IN ${sql.in(sourceThreadIds)}
          AND node.parent_node_id IS NOT NULL
          AND (request.status = 'pending'
            OR json_extract(request.payload_json, '$.decision') IN ('decline', 'cancel'))
      )
      SELECT item.turn_item_id, item.type, item.status,
        CASE item.type
          WHEN 'command_execution' THEN json_extract(item.payload_json, '$.input')
          WHEN 'file_change' THEN COALESCE(
            json_extract(item.payload_json, '$.changes[0].path'),
            json_extract(item.payload_json, '$.fileName')
          )
          ELSE item.payload_json -> '$.input'
        END AS value,
        json_extract(item.payload_json, '$.toolName') AS tool_name,
        json_extract(item.payload_json, '$.exitCode') AS exit_code,
        ${visibility === "hideSuccessful" ? sql`json_extract(item.payload_json, '$.output')` : sql`NULL`} AS output
      FROM orchestration_v2_projection_turn_items AS item
      WHERE item.thread_id IN ${sql.in(sourceThreadIds)}
        AND item.type IN ('command_execution', 'file_change', 'dynamic_tool')
        AND item.status <> 'idle'
        AND (item.node_id IS NULL OR item.node_id NOT IN held_nodes)
        -- Clients drop a running step once its turn is over, and one that waits behind a request.
        AND (item.status NOT IN ('pending', 'running', 'waiting') OR (
          EXISTS (
            SELECT 1 FROM orchestration_v2_projection_runs AS run
            WHERE run.run_id = item.run_id AND run.completed_at IS NULL
          ) AND NOT EXISTS (
            SELECT 1 FROM orchestration_v2_projection_runtime_requests AS request
            WHERE request.thread_id = item.thread_id AND request.status = 'pending'
          )
        ))
    `;
    const textById = new Map<string, string>();
    for (const step of steps) {
      if (
        visibility === "hideSuccessful" &&
        step.status === "completed" &&
        !(
          step.type === "command_execution" &&
          commandIndicatesFailure({
            exitCode: step.exit_code ?? undefined,
            output: step.output ?? undefined,
          })
        )
      )
        continue;
      if (step.type === "command_execution" && step.value === WORKSPACE_PREPARATION_INPUT) continue;
      const text = threadFindStepText(
        step.type === "command_execution"
          ? { type: step.type, input: step.value }
          : step.type === "file_change"
            ? { type: step.type, fileName: step.value }
            : {
                type: step.type,
                toolName: step.tool_name,
                input: yield* decodeToolInput(step.value),
              },
        cwd,
      );
      if (text !== null) textById.set(step.turn_item_id, text);
    }
    // A step without text keeps its place, since a search can start from it.
    return rows
      .filter((row) => ["command_execution", "file_change", "dynamic_tool"].includes(row.item.type))
      .map((row): RenderedDocument => {
        const text = textById.get(row.sourceItemId);
        return {
          ...row,
          entryId: row.sourceItemId,
          runId: row.item.runId,
          segments: text === undefined ? [] : [text],
          sourceLength: text?.length ?? 0,
        };
      });
  });
  /** By run, the text of every file listed under its answer. */
  const loadChangedFiles = Effect.fn("ThreadFind.loadChangedFiles")(function* (threadId: ThreadId) {
    const files = yield* sql<{
      run_id: RunId;
      path: string;
      repository_cwd: string | null;
      thread_cwd: string | null;
    }>`
      SELECT checkpoint.run_id, json_extract(file.value, '$.path') AS path,
        CASE WHEN json_extract(scope.payload_json, '$.repositoryPath') IS NOT NULL
          THEN json_extract(scope.payload_json, '$.cwd') END AS repository_cwd,
        json_extract(parent.payload_json, '$.cwd') AS thread_cwd
      FROM orchestration_v2_projection_checkpoints AS checkpoint
      JOIN orchestration_v2_projection_runs AS run
        ON run.run_id = checkpoint.run_id AND run.completed_at IS NOT NULL
      JOIN orchestration_v2_projection_checkpoint_scopes AS scope
        ON scope.scope_id = checkpoint.scope_id
      LEFT JOIN orchestration_v2_projection_checkpoint_scopes AS parent
        ON parent.scope_id = scope.parent_scope_id
      JOIN json_each(checkpoint.payload_json, '$.files') AS file
        ON file.key < ${MAX_WIRE_CHECKPOINT_FILES}
      WHERE checkpoint.thread_id = ${threadId}
        AND CASE WHEN json_extract(scope.payload_json, '$.repositoryPath') IS NULL
          THEN checkpoint.app_run_ordinal IS NOT NULL AND checkpoint.status <> 'stale'
          ELSE checkpoint.status = 'ready' END
    `;
    const byRun = new Map<RunId, string[]>();
    for (const file of files) {
      const folder =
        file.repository_cwd === null || file.thread_cwd === null
          ? undefined
          : relativeFolderPath(file.thread_cwd, file.repository_cwd);
      const text = threadFindChangedFileText(repositoryFilePath(folder ?? "", file.path));
      const listed = byRun.get(file.run_id);
      if (listed) listed.push(text);
      else byRun.set(file.run_id, [text]);
    }
    return byRun;
  });
  const makeTextCache = (capacity: number) =>
    Cache.make({ capacity, lookup: (key: TextKey) => Effect.sync(() => parseText(key)) });
  // Text keys are message content, so entries never go stale. Cache TTL only expires on access
  // and would keep the last searched threads forever. Each search borrows this for its whole
  // stream, and all of it is dropped once Find is idle.
  const findCaches = yield* RcRef.make({
    acquire: Effect.all({
      // Scans visit every message; a cache smaller than the thread churns without hits.
      text: makeTextCache(8192),
      // Bounded separately because each entry can hold a large body; typing reuses the parse.
      largeText: makeTextCache(32),
      scans: Effect.sync((): CompletedScans => new Map()),
      rendered: Effect.sync((): RenderedSnapshot => ({ current: undefined })),
    }),
    idleTimeToLive: "1 minute",
  });
  const readRevision = Effect.fn("ThreadFind.readRevision")(function* (
    threadIds: readonly ThreadId[],
  ) {
    const sources = yield* encodeThreadIds(threadIds);
    const revision = yield* sql<{ sequence: number }>`
      WITH RECURSIVE source_threads(thread_id) AS (
        SELECT value FROM json_each(${sources})
        UNION
        SELECT json_extract(t.payload_json, '$.forkedFrom.threadId')
        FROM orchestration_v2_projection_threads t
        JOIN source_threads s ON s.thread_id = t.thread_id
        WHERE json_extract(t.payload_json, '$.forkedFrom.type') = 'run'
      )
      SELECT COALESCE(MAX(sequence), 0) AS sequence FROM orchestration_events
      -- The planner otherwise walks every V2 event backwards from the newest,
      -- which takes seconds for a thread that has been idle a long time.
      INDEXED BY idx_orch_events_stream_sequence
      WHERE application_event_version = 2 AND aggregate_kind = 'thread'
        AND stream_id IN (SELECT thread_id FROM source_threads)
    `;
    return revision[0]?.sequence ?? 0;
  });
  const snapshot = Effect.fn("ThreadFind.snapshot")(
    function* (
      input: OrchestrationV2SearchThreadInput,
      scans: CompletedScans,
      renderedSnapshot: RenderedSnapshot,
    ) {
      const { threadId, theme, toolCallVisibility } = input;
      const active = yield* sql<{ cwd: string | null }>`
      SELECT COALESCE(json_extract(t.payload_json, '$.worktreePath'), p.workspace_root) AS cwd
      FROM orchestration_v2_projection_threads t JOIN projection_projects p ON p.project_id = t.project_id
      WHERE t.thread_id = ${threadId} AND t.deleted_at IS NULL AND p.deleted_at IS NULL
    `;
      if (!active[0]) return yield* new ProjectionStoreThreadNotFoundError({ threadId });
      const cwd = active[0].cwd ?? undefined;
      const cacheKey = yield* encodeCacheKey({
        threadId,
        cwd,
        query: input.query,
        skills: input.skills ?? [],
        ...(theme === undefined ? {} : { theme }),
        ...(toolCallVisibility === undefined ? {} : { toolCallVisibility }),
      });
      const cached = scans.get(cacheKey);
      if (cached && cached.sequence === (yield* readRevision(cached.sourceThreadIds))) {
        const selected = selectMatch(cached.documents, input);
        scans.delete(cacheKey);
        scans.set(cacheKey, cached);
        return { result: resultForSelection(selected, cached.documents, cached.sequence) };
      }
      const documentKey = yield* encodeCacheKey({
        threadId,
        cwd,
        skills: input.skills ?? [],
        ...(theme === undefined ? {} : { theme }),
        ...(toolCallVisibility === undefined ? {} : { toolCallVisibility }),
      });
      const rendered = renderedSnapshot.current;
      if (
        rendered?.key === documentKey &&
        rendered.sequence === (yield* readRevision(rendered.sourceThreadIds))
      ) {
        return {
          rendered: rendered.documents,
          cwd,
          sequence: rendered.sequence,
          cacheKey,
          documentKey,
          sourceThreadIds: rendered.sourceThreadIds,
        };
      }
      const index = yield* readIndex(threadId);
      const sourceThreadIds = [...new Set([threadId, ...index.map((row) => row.sourceThreadId)])];
      const sequence = yield* readRevision(sourceThreadIds);
      const positioned = index.map((row, position) => ({ ...row, position }));
      const candidates = positioned.filter((row) =>
        ["user_message", "assistant_message", "proposed_plan", "user_input_request"].includes(
          row.item.type,
        ),
      );
      const loadAll = Effect.fnUntraced(function* (rows: readonly FindRow[]) {
        const loaded: FindPayload[] = [];
        for (let start = 0; start < rows.length; start += 128) {
          loaded.push(...(yield* load(threadId, rows.slice(start, start + 128))));
        }
        return loaded;
      });
      const payloads = yield* loadAll(candidates);
      const steps =
        toolCallVisibility === "showAll" || toolCallVisibility === "hideSuccessful"
          ? yield* loadSteps(positioned, sourceThreadIds, cwd, toolCallVisibility)
          : [];
      const changedFiles =
        toolCallVisibility === undefined ? undefined : yield* loadChangedFiles(threadId);
      return {
        payloads,
        steps,
        changedFiles,
        cwd,
        sequence,
        cacheKey,
        documentKey,
        sourceThreadIds,
      };
    },
    (effect) => sql.withTransaction(effect).pipe(NodeSqliteClient.readOnly),
    (effect, input) =>
      effect.pipe(
        Effect.mapError((cause) =>
          isSnapshotError(cause)
            ? cause
            : new ProjectionStoreReadError({ threadId: input.threadId, cause }),
        ),
      ),
  );
  const searchThreadStream = (input: OrchestrationV2SearchThreadInput) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const { scans, rendered: renderedSnapshot, ...textCache } = yield* RcRef.get(findCaches);
        // Release SQLite before decoding and parsing. Both frames describe one snapshot.
        const data = yield* snapshot(input, scans, renderedSnapshot);
        if (data.result) return Stream.succeed(data.result);
        const { cwd, sequence, cacheKey, documentKey, sourceThreadIds } = data;
        const payloads = data.payloads ?? [];
        const decode = (row: FindPayload) =>
          decodeItem(row.payload).pipe(
            Effect.map((item) => ({ ...row, item })),
            Effect.mapError(
              (cause) => new ProjectionStoreReadError({ threadId: input.threadId, cause }),
            ),
          );
        // Answers rendered inside question cards must not appear as separate matches.
        const foldedAnswerRunIds = new Map<string, OrchestrationV2TurnItem["runId"]>();
        for (const payload of payloads) {
          if (payload.type !== "user_input_request") continue;
          const { item } = yield* decode(payload);
          if (item.type === "user_input_request" && item.questionAnswer)
            foldedAnswerRunIds.set(`async-answer:${item.questionAnswer.requestId}`, item.runId);
        }
        const rows: readonly (FindPayload | RenderedDocument)[] =
          data.rendered ??
          [
            ...payloads.filter(
              (row) =>
                row.type !== "user_input_request" &&
                !(row.type === "user_message" && foldedAnswerRunIds.get(row.entryId) === row.runId),
            ),
            ...(data.steps ?? []),
          ].sort((left, right) => left.position - right.position);
        // By position, the files listed under each turn's last answer.
        const changedFiles = new Map<number, readonly string[]>();
        const unlisted = new Map(data.changedFiles);
        for (const row of payloads.toReversed()) {
          const files = row.answers && row.runId !== null ? unlisted.get(row.runId) : undefined;
          if (files === undefined || row.runId === null) continue;
          changedFiles.set(row.position, files);
          unlisted.delete(row.runId);
        }
        const documents = new Map<number, FindDocument & RenderedDocument>();
        const count = Effect.fnUntraced(function* (row: FindPayload | RenderedDocument) {
          const cached = documents.get(row.position);
          if (cached) return cached;
          let rendered: RenderedDocument;
          if ("segments" in row) {
            rendered = row;
          } else {
            const decoded = yield* decode(row);
            const key = textKey(decoded.item, cwd, input.skills ?? [], input.theme);
            const segments = yield* Cache.get(
              key.text.length <= 32_768 ? textCache.text : textCache.largeText,
              key,
            );
            rendered = {
              ...documentFor(decoded, 0),
              segments: [...segments, ...(changedFiles.get(row.position) ?? [])],
              sourceLength: key.text.length,
            };
            // Only parsing takes long enough to hold up other work.
            yield* Effect.yieldNow;
          }
          const document = {
            ...rendered,
            count: countSegments(rendered.segments, input.query),
          };
          documents.set(row.position, document);
          return document;
        });
        const finish = Effect.gen(function* () {
          for (const row of rows) yield* count(row);
          const ordered = rows.map((row) => documents.get(row.position)!);
          renderedSnapshot.current =
            ordered.length <= 32_768 &&
            ordered.reduce(
              (size, doc) =>
                size + doc.sourceLength + doc.segments.reduce((sum, text) => sum + text.length, 0),
              0,
            ) <= 2_097_152
              ? { key: documentKey, sequence, documents: ordered, sourceThreadIds }
              : undefined;
          scans.delete(cacheKey);
          scans.set(cacheKey, {
            sequence,
            documents: ordered.map(
              ({ segments: _segments, sourceLength: _sourceLength, ...document }) => document,
            ),
            sourceThreadIds,
          });
          if (scans.size > 8) {
            const oldest = scans.keys().next().value;
            if (oldest !== undefined) scans.delete(oldest);
          }
          return resultForSelection(selectMatch(ordered, input), ordered, sequence);
        });
        if (input.index !== undefined || (input.offset ?? 0) !== 0)
          return Stream.fromEffect(finish);
        const anchor = Math.max(
          0,
          rows.findIndex((row) => row.entryId === input.start?.entryId),
        );
        for (let step = 0; step <= rows.length; step++) {
          const index = (anchor + step) % rows.length;
          const row = rows[index];
          if (!row) break;
          const document = yield* count(row);
          const occurrence =
            step === 0 && row.entryId === input.start?.entryId
              ? Math.min(input.start.occurrence, document.count)
              : 0;
          if (occurrence >= document.count) continue;
          const first: OrchestrationV2SearchThreadResult = {
            complete: false,
            snapshotSequence: sequence,
            totalMatches: 1,
            activeIndex: 0,
            match: { entryId: document.entryId, runId: document.runId, occurrence },
          };
          return Stream.concat(Stream.succeed(first), Stream.fromEffect(finish));
        }
        return Stream.fromEffect(finish);
      }),
    );
  return {
    searchThreadStream,
    searchThread: (input: OrchestrationV2SearchThreadInput) =>
      searchThreadStream(input).pipe(
        Stream.runCollect,
        Effect.map((results) => results[results.length - 1]!),
      ),
  };
});
