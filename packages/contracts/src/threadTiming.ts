import * as Schema from "effect/Schema";

import { NonNegativeInt, PositiveInt, ThreadId } from "./baseSchemas.ts";

/**
 * Where a thread's wall-clock time went. Categories are mutually exclusive on the wall clock
 * (see `THREAD_TIMING_PRIORITY`); `idle` is the remainder inside the activity window.
 */
export const THREAD_TIMING_CATEGORIES = [
  "waitingUser",
  "waitingExternal",
  "subagent",
  "tool",
  "maintenance",
  "model",
  "checkpoint",
  "other",
  "modelWait",
  "startup",
  "queue",
  "settle",
  "idle",
] as const;

export type ThreadTimingCategory = (typeof THREAD_TIMING_CATEGORIES)[number];

/**
 * Highest-priority category first: when intervals overlap, the earlier category owns that
 * moment. `idle` is not listed because it covers only uncovered time.
 */
export const THREAD_TIMING_PRIORITY = [
  "waitingUser",
  "waitingExternal",
  "subagent",
  "tool",
  "maintenance",
  "model",
  "checkpoint",
  "other",
  "modelWait",
  "startup",
  "queue",
  "settle",
] as const satisfies ReadonlyArray<Exclude<ThreadTimingCategory, "idle">>;

export const ThreadTimingBreakdown = Schema.Struct({
  waitingUser: NonNegativeInt,
  waitingExternal: NonNegativeInt,
  subagent: NonNegativeInt,
  tool: NonNegativeInt,
  maintenance: NonNegativeInt,
  model: NonNegativeInt,
  checkpoint: NonNegativeInt,
  other: NonNegativeInt,
  modelWait: NonNegativeInt,
  startup: NonNegativeInt,
  queue: NonNegativeInt,
  settle: NonNegativeInt,
  idle: NonNegativeInt,
});
export type ThreadTimingBreakdown = typeof ThreadTimingBreakdown.Type;

export const ThreadTimingSummary = Schema.Struct({
  threadId: ThreadId,
  title: Schema.String,
  provider: Schema.NullOr(Schema.String),
  model: Schema.NullOr(Schema.String),
  active: Schema.Boolean,
  windowStartMs: NonNegativeInt,
  windowEndMs: NonNegativeInt,
  wallTotalMs: NonNegativeInt,
  activeMs: NonNegativeInt,
  idleMs: NonNegativeInt,
  runCount: NonNegativeInt,
  breakdown: ThreadTimingBreakdown,
});
export type ThreadTimingSummary = typeof ThreadTimingSummary.Type;

export const ThreadTimingResource = Schema.Struct({
  key: Schema.String,
  ms: NonNegativeInt,
  count: NonNegativeInt,
});
export type ThreadTimingResource = typeof ThreadTimingResource.Type;

export const ThreadTimingSlowItem = Schema.Struct({
  id: Schema.String,
  ms: NonNegativeInt,
  type: Schema.String,
  label: Schema.String,
  status: Schema.String,
  runOrdinal: Schema.NullOr(PositiveInt),
});
export type ThreadTimingSlowItem = typeof ThreadTimingSlowItem.Type;

export const ThreadTimingWait = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  status: Schema.String,
  startMs: NonNegativeInt,
  endMs: NonNegativeInt,
  ms: NonNegativeInt,
});
export type ThreadTimingWait = typeof ThreadTimingWait.Type;

export const ThreadTimingSubagent = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  status: Schema.String,
  origin: Schema.NullOr(Schema.String),
  startMs: NonNegativeInt,
  endMs: NonNegativeInt,
  ms: NonNegativeInt,
});
export type ThreadTimingSubagent = typeof ThreadTimingSubagent.Type;

export const ThreadTimingRun = Schema.Struct({
  ordinal: PositiveInt,
  status: Schema.String,
  provider: Schema.NullOr(Schema.String),
  model: Schema.NullOr(Schema.String),
  requestedMs: NonNegativeInt,
  startedMs: Schema.NullOr(NonNegativeInt),
  completedMs: Schema.NullOr(NonNegativeInt),
  queueMs: NonNegativeInt,
  activeMs: NonNegativeInt,
  attempts: NonNegativeInt,
  breakdown: ThreadTimingBreakdown,
});
export type ThreadTimingRun = typeof ThreadTimingRun.Type;

export const ThreadTimingOverviewInput = Schema.Struct({
  days: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 365 })),
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
});
export type ThreadTimingOverviewInput = typeof ThreadTimingOverviewInput.Type;

export const ThreadTimingOverview = Schema.Struct({
  threads: Schema.Array(ThreadTimingSummary),
});
export type ThreadTimingOverview = typeof ThreadTimingOverview.Type;

export const ThreadTimingTimelineSegment = Schema.Struct({
  startMs: NonNegativeInt,
  endMs: NonNegativeInt,
  category: Schema.Literals(THREAD_TIMING_PRIORITY),
});
export type ThreadTimingTimelineSegment = typeof ThreadTimingTimelineSegment.Type;

export const ThreadTimingDetailInput = Schema.Struct({
  threadId: ThreadId,
  /** Include merged chronological segments for the timeline view. */
  includeTimeline: Schema.optionalKey(Schema.Boolean),
});
export type ThreadTimingDetailInput = typeof ThreadTimingDetailInput.Type;

export const ThreadTimingDetail = Schema.Struct({
  summary: ThreadTimingSummary,
  settledAtMs: Schema.NullOr(NonNegativeInt),
  deleted: Schema.Boolean,
  resourceByType: Schema.Array(ThreadTimingResource),
  resourceByTool: Schema.Array(ThreadTimingResource),
  slowestItems: Schema.Array(ThreadTimingSlowItem),
  waits: Schema.Array(ThreadTimingWait),
  waitCount: NonNegativeInt,
  waitTotalMs: NonNegativeInt,
  subagents: Schema.Array(ThreadTimingSubagent),
  subagentCount: NonNegativeInt,
  subagentTotalMs: NonNegativeInt,
  runs: Schema.Array(ThreadTimingRun),
  timeline: Schema.optionalKey(Schema.Array(ThreadTimingTimelineSegment)),
});
export type ThreadTimingDetail = typeof ThreadTimingDetail.Type;

export class ThreadTimingReadError extends Schema.TaggedError<ThreadTimingReadError>()(
  "ThreadTimingReadError",
  { cause: Schema.Defect() },
) {
  override get message(): string {
    return "Failed to read thread timing data.";
  }
}
