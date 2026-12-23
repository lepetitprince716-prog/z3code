import {
  addTurnMeters,
  type DailyTurnMeters,
  type DailyTurnMetersInput,
  EMPTY_TURN_METERS,
  type ThreadMeters,
  type ThreadMetersInput,
  type TurnMetersGroup,
  type TurnMetersPeriod,
  TurnMetersReadError,
  TurnTokenUsage,
  type TurnMeters as TurnMetersValue,
  UsageDay,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import { makeUsageDayFormatter, usageTimestampFilter } from "../usage/usageAggregation.ts";

interface ProviderTurnRow {
  readonly run_id: string;
  readonly status: string;
  readonly started_at: string | null;
  readonly usage_json: string | null;
  readonly first_request_at: string | null;
  readonly first_delta_at: string | null;
  readonly last_delta_at: string | null;
}

interface DailyProviderTurnRow extends ProviderTurnRow {
  readonly provider_instance_id: TurnMetersGroup["providerInstanceId"];
  readonly driver: TurnMetersGroup["driver"];
  readonly model: string;
  readonly project_id: TurnMetersGroup["projectId"];
  readonly project_title: string | null;
}

const HOUR_MS = 3_600_000;

const SETTLED_TURN_STATUSES = new Set(["completed", "interrupted", "failed", "cancelled"]);

const decodeUsage = Schema.decodeUnknownOption(Schema.fromJsonString(TurnTokenUsage));

const parseTime = (value: string | null) => {
  const ms = value === null ? Number.NaN : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

/** Token counts and stream time of one provider turn; the run decides turns and first token. */
function providerTurnMeters(row: ProviderTurnRow, usage: TurnTokenUsage | undefined) {
  const input = usage?.inputTokens;
  const output = usage?.outputTokens;
  const first = parseTime(row.first_delta_at);
  const last = parseTime(row.last_delta_at);
  const reported = input !== undefined && output !== undefined;
  const streaming = reported && first !== null && last !== null && last > first;
  return {
    ...EMPTY_TURN_METERS,
    ...(reported
      ? {
          inputTokens: input,
          outputTokens: output,
          ...(usage?.cachedInputTokens === undefined
            ? {}
            : { cacheReadTokens: usage.cachedInputTokens, cacheReadInputTokens: input }),
          ...(usage?.cacheCreationTokens === undefined
            ? {}
            : { cacheWriteTokens: usage.cacheCreationTokens }),
        }
      : {}),
    ...(streaming ? { streamedOutputTokens: output, streamingMs: last - first } : {}),
  } satisfies TurnMetersValue;
}

/**
 * One run, counted once however many provider turns its attempts took. The wait for the first
 * token is the first provider turn that produced anything. A turn that ran a local command
 * reports that command's counters, not model work, so it is left out.
 */
function runMeters(rows: ReadonlyArray<ProviderTurnRow>): TurnMetersValue | null {
  const turns = rows
    .map((row) => ({
      row,
      usage: Option.getOrUndefined(decodeUsage(row.usage_json)),
      startedAt: parseTime(row.started_at),
    }))
    .filter((turn) => turn.usage?.localCommand !== true)
    .toSorted(
      (left, right) =>
        (left.startedAt ?? Number.POSITIVE_INFINITY) -
        (right.startedAt ?? Number.POSITIVE_INFINITY),
    );
  if (turns.length === 0) return null;
  const sum = turns.reduce(
    (meters, turn) => addTurnMeters(meters, providerTurnMeters(turn.row, turn.usage)),
    EMPTY_TURN_METERS,
  );
  const firstTokenMs = turns
    .map((turn) => {
      const first = Math.min(
        parseTime(turn.row.first_delta_at) ?? Number.POSITIVE_INFINITY,
        parseTime(turn.row.first_request_at) ?? Number.POSITIVE_INFINITY,
      );
      return turn.startedAt === null || !Number.isFinite(first) || first < turn.startedAt
        ? null
        : first - turn.startedAt;
    })
    .find((wait) => wait !== null);
  return {
    ...sum,
    turns: 1,
    reportedTurns: turns.some(
      (turn) => turn.usage?.inputTokens !== undefined && turn.usage.outputTokens !== undefined,
    )
      ? 1
      : 0,
    firstTokenTurns: firstTokenMs === undefined ? 0 : 1,
    firstTokenMs: firstTokenMs ?? 0,
  };
}

function groupByRun<Row extends ProviderTurnRow>(rows: ReadonlyArray<Row>) {
  const byRun = new Map<string, Row[]>();
  for (const row of rows) {
    const runRows = byRun.get(row.run_id);
    if (runRows === undefined) byRun.set(row.run_id, [row]);
    else runRows.push(row);
  }
  return byRun;
}

/** Adds one run to the entry of its key; the first run of a key brings the entry's other fields. */
function addRun<Entry extends { readonly meters: TurnMetersValue }>(
  entries: Map<string, Entry>,
  key: string,
  entry: Entry,
) {
  const known = entries.get(key);
  entries.set(
    key,
    known === undefined ? entry : { ...known, meters: addTurnMeters(known.meters, entry.meters) },
  );
}

const shiftDay = (day: string, days: number) =>
  DateTime.formatIso(
    DateTime.makeUnsafe(Date.parse(`${day}T00:00:00.000Z`) + days * 86_400_000),
  ).slice(0, 10);

export class TurnMeters extends Context.Service<
  TurnMeters,
  {
    readonly readThread: (
      input: ThreadMetersInput,
      network?: Effect.Effect<ThreadMeters["network"]>,
    ) => Effect.Effect<ThreadMeters, TurnMetersReadError>;
    readonly readDaily: (
      input: DailyTurnMetersInput,
    ) => Effect.Effect<DailyTurnMeters, TurnMetersReadError>;
  }
>()("t3/meters/TurnMeters") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // The root items the model itself produced in a provider turn: streamed text and tool calls.
  const modelOutputItems = sql`
    FROM orchestration_v2_projection_turn_items AS item
    WHERE item.provider_turn_id = turn.provider_turn_id
      AND item.parent_item_id IS NULL
      AND item.type IN (
        'assistant_message', 'reasoning', 'proposed_plan', 'command_execution', 'file_change',
        'file_search', 'dynamic_tool', 'web_search', 'todo_list', 'subagent'
      )
  `;
  // A question for the person is a response too: what follows it waited for them, not the model.
  const firstRequest = sql`
    SELECT MIN(json_extract(item.payload_json, '$.startedAt'))
    FROM orchestration_v2_projection_turn_items AS item
    WHERE item.provider_turn_id = turn.provider_turn_id
      AND item.parent_item_id IS NULL
      AND item.type IN ('user_input_request', 'approval_request')
  `;
  // Output starts with the first of those items and ends with the last streamed text, or with
  // the start of the last tool call: a tool's completion time is its run, not model output.
  const providerTurnColumns = sql`
    attempt.run_id AS run_id,
    turn.status AS status,
    turn.started_at AS started_at,
    json_extract(turn.payload_json, '$.turnTokenUsage') AS usage_json,
    (
      SELECT MIN(json_extract(item.payload_json, '$.startedAt')) ${modelOutputItems}
    ) AS first_delta_at,
    (${firstRequest}) AS first_request_at,
    (
      SELECT MAX(
        CASE WHEN item.type IN ('assistant_message', 'reasoning', 'proposed_plan')
          THEN COALESCE(json_extract(item.payload_json, '$.completedAt'), item.updated_at)
          ELSE json_extract(item.payload_json, '$.startedAt')
        END
      ) ${modelOutputItems}
    ) AS last_delta_at
  `;

  const readThread = Effect.fn("TurnMeters.readThread")(
    function* (input: ThreadMetersInput, network?: Effect.Effect<ThreadMeters["network"]>) {
      const rows = yield* sql<ProviderTurnRow>`
        SELECT ${providerTurnColumns}
        FROM orchestration_v2_projection_run_attempts AS attempt
        JOIN orchestration_v2_projection_provider_turns AS turn
          ON turn.run_attempt_id = attempt.attempt_id AND turn.node_id = attempt.root_node_id
        WHERE attempt.thread_id = ${input.threadId}
          ${input.runId === undefined ? sql`` : sql`AND attempt.run_id = ${input.runId}`}
      `.pipe(NodeSqliteClient.readOnly);
      let meters = EMPTY_TURN_METERS;
      for (const runRows of groupByRun(rows).values()) {
        const run = runMeters(runRows);
        if (run !== null) meters = addTurnMeters(meters, run);
      }
      return {
        meters,
        settled: rows.every((row) => SETTLED_TURN_STATUSES.has(row.status)),
        network: network && input.runId === undefined ? yield* network : null,
      } satisfies ThreadMeters;
    },
    Effect.mapError((cause) => new TurnMetersReadError({ scope: "thread", cause })),
  );

  const readDaily = Effect.fn("TurnMeters.readDaily")(
    function* (input: DailyTurnMetersInput) {
      // Started-at holds UTC ISO text, so a day of slack each side covers every zone's day.
      const rows = yield* sql<DailyProviderTurnRow>`
        SELECT ${providerTurnColumns},
          run.provider_instance_id AS provider_instance_id,
          provider_thread.driver AS driver,
          json_extract(run.payload_json, '$.modelSelection.model') AS model,
          thread.project_id AS project_id,
          project.title AS project_title
        FROM orchestration_v2_projection_provider_turns AS turn
        JOIN orchestration_v2_projection_run_attempts AS attempt
          ON attempt.attempt_id = turn.run_attempt_id AND attempt.root_node_id = turn.node_id
        JOIN orchestration_v2_projection_runs AS run ON run.run_id = attempt.run_id
        LEFT JOIN orchestration_v2_projection_provider_threads AS provider_thread
          ON provider_thread.provider_thread_id = turn.provider_thread_id
        LEFT JOIN orchestration_v2_projection_threads AS thread
          ON thread.thread_id = attempt.thread_id
        LEFT JOIN projection_projects AS project ON project.project_id = thread.project_id
        WHERE turn.started_at >= ${shiftDay(input.sinceDay, -1)}
          AND turn.started_at < ${shiftDay(input.untilDay, 2)}
      `.pipe(NodeSqliteClient.readOnly);
      const toDay = makeUsageDayFormatter(input.timeZone);
      const hourly =
        input.sinceTime && input.untilTime
          ? { sinceTimeMs: Date.parse(input.sinceTime), untilTimeMs: Date.parse(input.untilTime) }
          : null;
      const inRange = usageTimestampFilter({ ...input, ...hourly });
      const byDay = new Map<string, { day: UsageDay; meters: TurnMetersValue }>();
      const byPeriod = new Map<string, TurnMetersPeriod>();
      const byGroup = new Map<string, TurnMetersGroup>();
      for (const runRows of groupByRun(rows).values()) {
        const startedAt = Math.min(
          ...runRows.map((row) => parseTime(row.started_at) ?? Number.POSITIVE_INFINITY),
        );
        if (!inRange(startedAt)) continue;
        const day = toDay(startedAt);
        if (day === null) continue;
        const [run] = runRows;
        const meters = runMeters(runRows);
        if (run === undefined || meters === null) continue;
        const start =
          hourly === null
            ? day
            : DateTime.formatIso(
                DateTime.makeUnsafe(startedAt - ((startedAt - hourly.sinceTimeMs) % HOUR_MS)),
              );
        const providerInstanceId = run.provider_instance_id;
        addRun(byDay, day, { day: UsageDay.make(day), meters });
        addRun(byPeriod, `${start}\0${providerInstanceId}`, { start, providerInstanceId, meters });
        addRun(byGroup, `${providerInstanceId}\0${run.model}\0${run.project_id}`, {
          providerInstanceId,
          driver: run.driver,
          model: run.model,
          projectId: run.project_id,
          projectTitle: run.project_title,
          meters,
        });
      }
      return {
        days: [...byDay.values()].toSorted((left, right) => left.day.localeCompare(right.day)),
        breakdown: {
          periods: [...byPeriod.values()].toSorted((left, right) =>
            left.start.localeCompare(right.start),
          ),
          groups: [...byGroup.values()],
        },
      } satisfies DailyTurnMeters;
    },
    Effect.mapError((cause) => new TurnMetersReadError({ scope: "daily", cause })),
  );

  return TurnMeters.of({ readThread, readDaily });
});

export const layer = Layer.effect(TurnMeters, make);
