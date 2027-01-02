import { assert, describe, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ThreadTimingService from "./ThreadTimingService.ts";

const BASE_MS = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-01-10T00:00:00.000Z"));
const at = (seconds: number): string =>
  DateTime.formatIso(DateTime.makeUnsafe(BASE_MS + seconds * 1_000));

const layer = ThreadTimingService.layer.pipe(Layer.provideMerge(SqlitePersistence.layerMemory));

describe("ThreadTimingService", () => {
  it.layer(layer)("reads thread timing from the projection tables", (it) => {
    it.effect("returns overview summaries and the detail breakdown", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const service = yield* ThreadTimingService.ThreadTimingService;
        const threadId = "thread-service-test";
        const runId = "run:thread-service-test:1";

        yield* TestClock.setTime(BASE_MS + 360_000);

        yield* sql`
          INSERT INTO orchestration_v2_projection_threads (
            thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
            created_at, updated_at, payload_json
          ) VALUES (
            ${threadId}, ${"project-test"}, ${"Service test"}, ${"codex"}, ${"full-access"},
            ${"default"}, ${at(0)}, ${at(0)}, ${"{}"}
          )
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_runs (
            run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json
          ) VALUES (
            ${runId}, ${threadId}, ${1}, ${"codex"}, ${"completed"}, ${at(0)}, ${at(60)},
            ${JSON.stringify({
              startedAt: at(10),
              providerInstanceId: "codex",
              modelSelection: { model: "gpt-test" },
            })}
          )
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_run_attempts (
            attempt_id, thread_id, run_id, attempt_ordinal, root_node_id, provider,
            provider_thread_id, status, payload_json
          ) VALUES (
            ${"attempt-1"}, ${threadId}, ${runId}, ${1}, ${"node-root"}, ${"codex"},
            ${"pt-1"}, ${"completed"}, ${"{}"}
          )
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_provider_turns (
            provider_turn_id, thread_id, provider_thread_id, node_id, run_attempt_id,
            ordinal, status, started_at, completed_at, payload_json
          ) VALUES (
            ${"turn-1"}, ${threadId}, ${"pt-1"}, ${"node-turn"}, ${"attempt-1"},
            ${1}, ${"completed"}, ${at(10)}, ${at(55)}, ${"{}"}
          )
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_turn_items (
            turn_item_id, thread_id, run_id, node_id, provider_thread_id, provider_turn_id,
            parent_item_id, ordinal, type, status, updated_at, payload_json
          ) VALUES (
            ${"item-cmd"}, ${threadId}, ${runId}, ${"node-cmd"}, ${"pt-1"}, ${null},
            ${null}, ${1}, ${"command_execution"}, ${"completed"}, ${at(40)},
            ${JSON.stringify({
              startedAt: at(20),
              completedAt: at(40),
              input: "echo hi",
            })}
          )
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_runtime_requests (
            runtime_request_id, thread_id, node_id, provider_turn_id, kind, status,
            created_at, resolved_at, payload_json
          ) VALUES (
            ${"req-1"}, ${threadId}, ${"node-req"}, ${null}, ${"user_input"}, ${"resolved"},
            ${at(30)}, ${at(35)}, ${"{}"}
          )
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_subagents (
            subagent_id, thread_id, run_id, parent_node_id, provider, status, origin,
            started_at, completed_at, updated_at, payload_json
          ) VALUES (
            ${"sub-1"}, ${threadId}, ${runId}, ${"node-root"}, ${"codex"}, ${"completed"},
            ${"app_owned"}, ${at(15)}, ${at(18)}, ${at(18)},
            ${JSON.stringify({ title: "Helper" })}
          )
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_checkpoints (
            checkpoint_id, thread_id, scope_id, run_id, node_id, ordinal_within_scope,
            status, captured_at, payload_json
          ) VALUES (
            ${"cp-1"}, ${threadId}, ${"scope-1"}, ${runId}, ${"node-root"}, ${1},
            ${"captured"}, ${at(62)}, ${"{}"}
          )
        `;

        const overview = yield* service.readOverview({ days: 7, limit: 10 });
        assert.lengthOf(overview.threads, 1);
        const summary = overview.threads[0]!;
        assert.strictEqual(summary.threadId, ThreadId.make(threadId));
        assert.strictEqual(summary.title, "Service test");
        assert.strictEqual(summary.provider, "codex");
        assert.strictEqual(summary.model, "gpt-test");
        assert.strictEqual(summary.wallTotalMs, 62_000);
        assert.strictEqual(summary.activeMs, 62_000);
        assert.strictEqual(summary.runCount, 1);
        assert.deepStrictEqual(summary.breakdown, {
          waitingUser: 5_000,
          waitingExternal: 0,
          subagent: 3_000,
          tool: 15_000,
          maintenance: 0,
          model: 0,
          checkpoint: 0,
          other: 0,
          modelWait: 22_000,
          startup: 5_000,
          queue: 10_000,
          settle: 2_000,
          idle: 0,
        });

        const detail = yield* service.readDetail({ threadId: ThreadId.make(threadId) });
        assert.isNotNull(detail);
        assert.strictEqual(detail?.runs.length, 1);
        assert.strictEqual(detail?.runs[0]?.activeMs, 50_000);
        assert.strictEqual(detail?.runs[0]?.queueMs, 10_000);
        assert.strictEqual(detail?.runs[0]?.breakdown.tool, 15_000);
        assert.strictEqual(detail?.runs[0]?.breakdown.modelWait, 22_000);
        assert.deepStrictEqual(detail?.resourceByTool, [
          { key: "command_execution", ms: 20_000, count: 1 },
        ]);
        assert.deepStrictEqual(detail?.slowestItems, [
          {
            id: "item-cmd",
            ms: 20_000,
            type: "command_execution",
            label: "echo hi",
            status: "completed",
            runOrdinal: 1,
          },
        ]);
        assert.strictEqual(detail?.waitCount, 1);
        assert.strictEqual(detail?.waitTotalMs, 5_000);
        assert.strictEqual(detail?.waits[0]?.id, "req-1");
        assert.strictEqual(detail?.subagentCount, 1);
        assert.strictEqual(detail?.subagents[0]?.title, "Helper");

        const withTimeline = yield* service.readDetail({
          threadId: ThreadId.make(threadId),
          includeTimeline: true,
        });
        assert.isNotNull(withTimeline?.timeline);
        assert.deepStrictEqual(
          withTimeline?.timeline?.map((segment) => segment.category),
          [
            "queue",
            "modelWait",
            "subagent",
            "modelWait",
            "tool",
            "waitingUser",
            "tool",
            "modelWait",
            "startup",
            "settle",
          ],
        );
        assert.strictEqual(detail?.timeline, undefined);

        const missing = yield* service.readDetail({ threadId: ThreadId.make("missing-thread") });
        assert.strictEqual(missing, null);
      }),
    );

    it.effect("drops threads whose activity is older than the requested window", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const service = yield* ThreadTimingService.ThreadTimingService;
        yield* TestClock.setTime(BASE_MS + 40 * 86_400_000);

        const oldAt = (days: number) => at(-days * 86_400);
        yield* sql`
          INSERT INTO orchestration_v2_projection_threads (
            thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
            created_at, updated_at, payload_json
          ) VALUES (
            ${"thread-old"}, ${"project-old"}, ${"Old thread"}, ${"codex"}, ${"full-access"},
            ${"default"}, ${oldAt(30)}, ${oldAt(30)}, ${"{}"}
          )
        `;
        yield* sql`
          INSERT INTO orchestration_v2_projection_runs (
            run_id, thread_id, ordinal, provider, status, requested_at, completed_at, payload_json
          ) VALUES (
            ${"run-old"}, ${"thread-old"}, ${1}, ${"codex"}, ${"completed"}, ${oldAt(30)},
            ${oldAt(30)}, ${JSON.stringify({ startedAt: oldAt(30) })}
          )
        `;

        const overview = yield* service.readOverview({ days: 7, limit: 10 });
        assert.isEmpty(overview.threads);
      }),
    );
  });
});
