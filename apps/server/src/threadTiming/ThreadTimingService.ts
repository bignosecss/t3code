import {
  type ThreadTimingDetail,
  type ThreadTimingDetailInput,
  type ThreadTimingOverview,
  type ThreadTimingOverviewInput,
  ThreadTimingReadError,
} from "@t3tools/contracts/threadTiming";
import { readOnly } from "@t3tools/shared/nodeSqliteClient";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import {
  analyzeThreadTiming,
  type ThreadTimingAttemptRow,
  type ThreadTimingCheckpointRow,
  type ThreadTimingItemRow,
  type ThreadTimingRequestRow,
  type ThreadTimingRunRow,
  type ThreadTimingSubagentRow,
  type ThreadTimingThreadRow,
  type ThreadTimingTurnRow,
} from "./timingAggregation.ts";

export class ThreadTimingService extends Context.Service<
  ThreadTimingService,
  {
    readonly readOverview: (
      input: ThreadTimingOverviewInput,
    ) => Effect.Effect<ThreadTimingOverview, ThreadTimingReadError>;
    readonly readDetail: (
      input: ThreadTimingDetailInput,
    ) => Effect.Effect<ThreadTimingDetail | null, ThreadTimingReadError>;
  }
>()("t3/threadTiming/ThreadTimingService") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const failed = (cause: unknown) => new ThreadTimingReadError({ cause });

  const loadThread = Effect.fnUntraced(function* (
    threadId: string,
    nowMs: number,
    includeTimeline = false,
  ) {
    const threadRows = yield* sql<ThreadTimingThreadRow>`
      SELECT
        thread_id AS "threadId",
        title AS "title",
        default_provider AS "defaultProvider",
        created_at AS "createdAt",
        updated_at AS "updatedAt",
        payload_json AS "payloadJson"
      FROM orchestration_v2_projection_threads
      WHERE thread_id = ${threadId}
    `;
    const thread = threadRows[0];
    if (thread === undefined) return null;

    const runs = yield* sql<ThreadTimingRunRow>`
      SELECT
        run_id AS "id",
        ordinal AS "ordinal",
        status AS "status",
        requested_at AS "requestedAt",
        completed_at AS "completedAt",
        payload_json AS "payloadJson"
      FROM orchestration_v2_projection_runs
      WHERE thread_id = ${threadId}
      ORDER BY ordinal
    `;

    const attempts = yield* sql<ThreadTimingAttemptRow>`
      SELECT run_id AS "runId", COUNT(*) AS "attempts"
      FROM orchestration_v2_projection_run_attempts
      WHERE thread_id = ${threadId}
      GROUP BY run_id
    `;

    const items = yield* sql<ThreadTimingItemRow>`
      SELECT
        turn_item_id AS "id",
        run_id AS "runId",
        type AS "type",
        status AS "status",
        json_extract(payload_json, '$.startedAt') AS "startedAt",
        json_extract(payload_json, '$.completedAt') AS "completedAt",
        json_extract(payload_json, '$.updatedAt') AS "updatedAt",
        json_extract(payload_json, '$.title') AS "title",
        json_extract(payload_json, '$.toolName') AS "toolName",
        substr(CAST(json_extract(payload_json, '$.input') AS TEXT), 1, 400) AS "input",
        substr(CAST(json_extract(payload_json, '$.description') AS TEXT), 1, 400) AS "description",
        substr(CAST(json_extract(payload_json, '$.fileName') AS TEXT), 1, 400) AS "fileName",
        substr(CAST(json_extract(payload_json, '$.patterns') AS TEXT), 1, 400) AS "patterns"
      FROM orchestration_v2_projection_turn_items
      WHERE thread_id = ${threadId}
      ORDER BY ordinal
    `;

    const requests = yield* sql<ThreadTimingRequestRow>`
      SELECT
        runtime_request_id AS "id",
        kind AS "kind",
        status AS "status",
        created_at AS "createdAt",
        resolved_at AS "resolvedAt"
      FROM orchestration_v2_projection_runtime_requests
      WHERE thread_id = ${threadId}
      ORDER BY created_at
    `;

    const turns = yield* sql<ThreadTimingTurnRow>`
      SELECT
        provider_turn_id AS "id",
        status AS "status",
        started_at AS "startedAt",
        completed_at AS "completedAt"
      FROM orchestration_v2_projection_provider_turns
      WHERE thread_id = ${threadId}
      ORDER BY started_at
    `;

    const subagents = yield* sql<ThreadTimingSubagentRow>`
      SELECT
        subagent_id AS "id",
        run_id AS "runId",
        status AS "status",
        started_at AS "startedAt",
        completed_at AS "completedAt",
        updated_at AS "updatedAt",
        json_extract(payload_json, '$.title') AS "title",
        json_extract(payload_json, '$.origin') AS "origin"
      FROM orchestration_v2_projection_subagents
      WHERE thread_id = ${threadId}
      ORDER BY started_at
    `;

    const checkpoints = yield* sql<ThreadTimingCheckpointRow>`
      SELECT
        checkpoint_id AS "id",
        run_id AS "runId",
        status AS "status",
        captured_at AS "capturedAt"
      FROM orchestration_v2_projection_checkpoints
      WHERE thread_id = ${threadId}
      ORDER BY captured_at
    `;

    return analyzeThreadTiming(
      {
        thread,
        runs,
        attemptsByRun: new Map(attempts.map((row) => [row.runId, row.attempts])),
        items,
        requests,
        turns,
        subagents,
        checkpoints,
      },
      nowMs,
      { includeTimeline },
    );
  });

  const readOverview = Effect.fn("ThreadTimingService.readOverview")(function* (
    input: ThreadTimingOverviewInput,
  ) {
    const nowMs = yield* Clock.currentTimeMillis;
    const nowIso = DateTime.formatIso(DateTime.makeUnsafe(nowMs));
    const cutoffIso = DateTime.formatIso(DateTime.makeUnsafe(nowMs - input.days * 86_400_000));

    const ranked = yield* sql<{ readonly threadId: string }>`
      SELECT
        thread_id AS "threadId",
        SUM(
          MAX(
            0,
            julianday(COALESCE(completed_at, ${nowIso})) -
              julianday(
                COALESCE(json_extract(payload_json, '$.startedAt'), requested_at)
              )
          )
        ) AS "activeDays"
      FROM orchestration_v2_projection_runs
      WHERE requested_at >= ${cutoffIso}
        OR completed_at >= ${cutoffIso}
        OR completed_at IS NULL
      GROUP BY thread_id
      ORDER BY "activeDays" DESC
      LIMIT ${input.limit}
    `.pipe(readOnly, Effect.mapError(failed));

    const threads = [];
    for (const row of ranked) {
      const analyzed = yield* loadThread(row.threadId, nowMs).pipe(
        readOnly,
        Effect.mapError(failed),
      );
      if (analyzed !== null) threads.push(analyzed.summary);
    }
    return {
      threads: threads.toSorted((a, b) => b.activeMs - a.activeMs),
    };
  });

  const readDetail = Effect.fn("ThreadTimingService.readDetail")(function* (
    input: ThreadTimingDetailInput,
  ) {
    const nowMs = yield* Clock.currentTimeMillis;
    const analyzed = yield* loadThread(input.threadId, nowMs, input.includeTimeline === true).pipe(
      readOnly,
      Effect.mapError(failed),
    );
    return analyzed?.detail ?? null;
  });

  return ThreadTimingService.of({ readOverview, readDetail });
});

export const layer = Layer.effect(ThreadTimingService, make);
