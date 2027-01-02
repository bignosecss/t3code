import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import {
  analyzeThreadTiming,
  type ThreadTimingItemRow,
  type ThreadTimingSource,
} from "./timingAggregation.ts";

const BASE_MS = DateTime.toEpochMillis(DateTime.makeUnsafe("2026-01-10T00:00:00.000Z"));
const at = (seconds: number): string =>
  DateTime.formatIso(DateTime.makeUnsafe(BASE_MS + seconds * 1_000));

function item(
  overrides: Partial<ThreadTimingItemRow> & Pick<ThreadTimingItemRow, "id" | "type">,
): ThreadTimingItemRow {
  return {
    runId: "run-1",
    status: "completed",
    startedAt: null,
    completedAt: null,
    updatedAt: null,
    title: null,
    toolName: null,
    input: null,
    description: null,
    fileName: null,
    patterns: null,
    ...overrides,
  };
}

function source(overrides: Partial<ThreadTimingSource> = {}): ThreadTimingSource {
  return {
    thread: {
      threadId: "thread:test",
      title: "Test thread",
      defaultProvider: "codex",
      createdAt: at(0),
      updatedAt: at(0),
      payloadJson: "{}",
    },
    runs: [],
    attemptsByRun: new Map(),
    items: [],
    requests: [],
    turns: [],
    subagents: [],
    checkpoints: [],
    ...overrides,
  };
}

function run(
  ordinal: number,
  requestedAt: number,
  startedAt: number | null,
  completedAt: number | null,
  status = "completed",
) {
  return {
    id: `run-${ordinal}`,
    ordinal,
    status,
    requestedAt: at(requestedAt),
    completedAt: completedAt === null ? null : at(completedAt),
    payloadJson: JSON.stringify({
      ...(startedAt === null ? {} : { startedAt: at(startedAt) }),
      providerInstanceId: "codex",
      modelSelection: { model: "gpt-test" },
    }),
  };
}

describe("analyzeThreadTiming", () => {
  it("splits wall-clock time into exclusive categories with clear priority", () => {
    const rows = source({
      runs: [run(1, 0, 60, 660), run(2, 1200, 1200, 1260)],
      attemptsByRun: new Map([["run-1", 2]]),
      turns: [
        {
          id: "turn-1",
          status: "completed",
          startedAt: at(90),
          completedAt: at(630),
        },
      ],
      items: [
        item({ id: "msg", type: "user_message", startedAt: at(0), completedAt: at(5) }),
        item({ id: "reason-1", type: "reasoning", startedAt: at(90), completedAt: at(180) }),
        item({
          id: "cmd",
          type: "command_execution",
          startedAt: at(180),
          completedAt: at(300),
          input: "pnpm test",
        }),
        item({
          id: "wait",
          type: "dynamic_tool",
          startedAt: at(300),
          completedAt: at(360),
          toolName: "mcp__t3-code__t3_thread_wait",
        }),
        item({
          id: "subitem",
          type: "subagent",
          startedAt: at(360),
          completedAt: at(420),
          title: "Review",
        }),
        item({ id: "compact", type: "compaction", startedAt: at(420), completedAt: at(450) }),
        item({ id: "cp-item", type: "checkpoint", startedAt: at(450), completedAt: at(465) }),
        item({
          id: "notify",
          type: "notification",
          startedAt: at(465),
          completedAt: at(480),
        }),
        item({
          id: "other-tool",
          type: "dynamic_tool",
          startedAt: at(480),
          completedAt: at(510),
          toolName: "mcp__x__tool",
        }),
        item({
          id: "assistant",
          type: "assistant_message",
          startedAt: at(510),
          completedAt: at(540),
        }),
        item({
          id: "reason-2",
          type: "reasoning",
          runId: "run-2",
          startedAt: at(1200),
          completedAt: at(1260),
        }),
      ],
      requests: [
        {
          id: "req-1",
          kind: "user_input",
          status: "resolved",
          createdAt: at(210),
          resolvedAt: at(270),
        },
      ],
      subagents: [
        {
          id: "sub-agent-1",
          runId: "run-1",
          status: "completed",
          startedAt: at(360),
          completedAt: at(420),
          updatedAt: at(420),
          title: "Review",
          origin: "app_owned",
        },
      ],
      checkpoints: [{ id: "cp-1", runId: "run-1", status: "captured", capturedAt: at(662) }],
    });

    const { summary, detail } = analyzeThreadTiming(rows, BASE_MS + 2_000_000);

    assert.strictEqual(summary.windowStartMs, BASE_MS);
    assert.strictEqual(summary.wallTotalMs, 1_260_000);
    assert.strictEqual(summary.runCount, 2);
    assert.strictEqual(summary.active, false);
    assert.strictEqual(summary.model, "gpt-test");
    assert.strictEqual(summary.provider, "codex");

    // Wall-clock categories are mutually exclusive and sum to the window.
    assert.deepStrictEqual(summary.breakdown, {
      waitingUser: 60_000,
      waitingExternal: 60_000,
      subagent: 60_000,
      tool: 90_000,
      maintenance: 30_000,
      model: 180_000,
      checkpoint: 15_000,
      other: 15_000,
      modelWait: 90_000,
      startup: 60_000,
      queue: 60_000,
      settle: 2_000,
      idle: 538_000,
    });
    assert.strictEqual(
      Object.values(summary.breakdown).reduce((sum, ms) => sum + ms, 0),
      summary.wallTotalMs,
    );
    assert.strictEqual(summary.activeMs, 722_000);
    assert.strictEqual(summary.idleMs, 538_000);

    const run1 = detail.runs[0]!;
    assert.strictEqual(run1.ordinal, 1);
    assert.strictEqual(run1.attempts, 2);
    assert.strictEqual(run1.queueMs, 60_000);
    assert.strictEqual(run1.activeMs, 600_000);
    assert.deepStrictEqual(run1.breakdown, {
      waitingUser: 60_000,
      waitingExternal: 60_000,
      subagent: 60_000,
      tool: 90_000,
      maintenance: 30_000,
      model: 120_000,
      checkpoint: 15_000,
      other: 15_000,
      modelWait: 90_000,
      startup: 60_000,
      queue: 0,
      settle: 0,
      idle: 0,
    });

    const run2 = detail.runs[1]!;
    assert.strictEqual(run2.activeMs, 60_000);
    assert.strictEqual(run2.breakdown.model, 60_000);

    // Resource sums are independent of wall-clock priority; wait tools stay out of tool totals.
    const byType = new Map(detail.resourceByType.map((entry) => [entry.key, entry]));
    assert.deepStrictEqual(byType.get("command_execution"), {
      key: "command_execution",
      ms: 120_000,
      count: 1,
    });
    assert.deepStrictEqual(byType.get("dynamic_tool"), {
      key: "dynamic_tool",
      ms: 90_000,
      count: 2,
    });
    assert.strictEqual(byType.get("user_message"), undefined);

    const byTool = new Map(detail.resourceByTool.map((entry) => [entry.key, entry]));
    assert.deepStrictEqual(byTool.get("command_execution"), {
      key: "command_execution",
      ms: 120_000,
      count: 1,
    });
    assert.deepStrictEqual(byTool.get("mcp__x__tool"), {
      key: "mcp__x__tool",
      ms: 30_000,
      count: 1,
    });
    assert.strictEqual(byTool.has("mcp__t3-code__t3_thread_wait"), false);

    assert.strictEqual(detail.slowestItems[0]?.id, "cmd");
    assert.strictEqual(detail.slowestItems[0]?.ms, 120_000);
    assert.strictEqual(detail.slowestItems[0]?.label, "pnpm test");
    assert.strictEqual(detail.slowestItems[0]?.runOrdinal, 1);

    assert.strictEqual(detail.waitCount, 1);
    assert.strictEqual(detail.waitTotalMs, 60_000);
    assert.deepStrictEqual(detail.waits[0], {
      id: "req-1",
      kind: "user_input",
      status: "resolved",
      startMs: BASE_MS + 210_000,
      endMs: BASE_MS + 270_000,
      ms: 60_000,
    });

    assert.strictEqual(detail.subagentCount, 1);
    assert.strictEqual(detail.subagentTotalMs, 60_000);
    assert.strictEqual(detail.subagents[0]?.id, "sub-agent-1");
    assert.strictEqual(detail.subagents[0]?.title, "Review");
  });

  it("excludes the auto-settlement delay from the activity window", () => {
    const rows = source({
      thread: {
        threadId: "thread:settled",
        title: "Settled thread",
        defaultProvider: "codex",
        createdAt: at(0),
        updatedAt: at(3 * 86_400),
        payloadJson: JSON.stringify({ settledAt: at(3 * 86_400) }),
      },
      runs: [run(1, 0, 10, 60)],
      items: [
        item({ id: "cmd", type: "command_execution", startedAt: at(20), completedAt: at(50) }),
      ],
      checkpoints: [{ id: "cp", runId: "run-1", status: "captured", capturedAt: at(62) }],
    });

    const { summary } = analyzeThreadTiming(rows, BASE_MS + 10 * 86_400_000);

    assert.strictEqual(summary.windowEndMs, BASE_MS + 62_000);
    assert.strictEqual(summary.wallTotalMs, 62_000);
    assert.strictEqual(summary.breakdown.settle, 2_000);
    assert.strictEqual(summary.breakdown.idle, 0);
  });

  it("extends an active thread to now and clamps running items to now", () => {
    const nowMs = BASE_MS + 100_000;
    const rows = source({
      runs: [run(1, 0, 10, null, "running")],
      items: [
        item({
          id: "running-tool",
          type: "command_execution",
          status: "running",
          startedAt: at(20),
          updatedAt: at(20),
        }),
        item({ id: "no-start", type: "reasoning", updatedAt: at(30) }),
        item({
          id: "queued-item",
          type: "web_search",
          status: "queued",
          startedAt: at(40),
          updatedAt: at(45),
        }),
      ],
    });

    const { summary, detail } = analyzeThreadTiming(rows, nowMs);

    assert.strictEqual(summary.active, true);
    assert.strictEqual(summary.windowEndMs, nowMs);
    // The running tool covers 20s..now on the wall clock; the overlapping 40s..45s item adds to
    // resource totals only.
    assert.strictEqual(summary.breakdown.tool, 80_000);
    assert.strictEqual(summary.breakdown.startup, 10_000);
    assert.strictEqual(
      detail.resourceByType.find((entry) => entry.key === "web_search")?.ms,
      5_000,
    );
    assert.strictEqual(detail.runs[0]?.activeMs, 90_000);
    assert.strictEqual(detail.runs[0]?.queueMs, 10_000);
  });

  it("counts a queued run's wait to now without inventing run activity", () => {
    const nowMs = BASE_MS + 30_000;
    const rows = source({
      runs: [run(1, 0, null, null, "queued")],
    });

    const { summary, detail } = analyzeThreadTiming(rows, nowMs);

    assert.strictEqual(summary.breakdown.queue, 30_000);
    assert.strictEqual(summary.breakdown.startup, 0);
    assert.strictEqual(detail.runs[0]?.startedMs, null);
    assert.strictEqual(detail.runs[0]?.queueMs, 30_000);
    assert.strictEqual(detail.runs[0]?.activeMs, 0);
  });
});
