import {
  type ThreadTimingBreakdown,
  type ThreadTimingCategory,
  type ThreadTimingDetail,
  type ThreadTimingResource,
  type ThreadTimingRun,
  type ThreadTimingSlowItem,
  type ThreadTimingSubagent,
  type ThreadTimingSummary,
  type ThreadTimingWait,
  THREAD_TIMING_PRIORITY,
} from "@t3tools/contracts/threadTiming";
import { ThreadId } from "@t3tools/contracts/baseSchemas";

const THREAD_TIMING_IDLE: ThreadTimingCategory = "idle";

export interface ThreadTimingThreadRow {
  readonly threadId: string;
  readonly title: string;
  readonly defaultProvider: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly payloadJson: string;
}

export interface ThreadTimingRunRow {
  readonly id: string;
  readonly ordinal: number;
  readonly status: string;
  readonly requestedAt: string;
  readonly completedAt: string | null;
  readonly payloadJson: string;
}

export interface ThreadTimingAttemptRow {
  readonly runId: string;
  readonly attempts: number;
}

export interface ThreadTimingItemRow {
  readonly id: string;
  readonly runId: string | null;
  readonly type: string;
  readonly status: string;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly updatedAt: string | null;
  readonly title: string | null;
  readonly toolName: string | null;
  readonly input: string | null;
  readonly description: string | null;
  readonly fileName: string | null;
  readonly patterns: string | null;
}

export interface ThreadTimingRequestRow {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
}

export interface ThreadTimingTurnRow {
  readonly id: string;
  readonly status: string;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
}

export interface ThreadTimingSubagentRow {
  readonly id: string;
  readonly runId: string | null;
  readonly status: string;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly updatedAt: string | null;
  readonly title: string | null;
  readonly origin: string | null;
}

export interface ThreadTimingCheckpointRow {
  readonly id: string;
  readonly runId: string | null;
  readonly status: string;
  readonly capturedAt: string | null;
}

export interface ThreadTimingSource {
  readonly thread: ThreadTimingThreadRow;
  readonly runs: ReadonlyArray<ThreadTimingRunRow>;
  readonly attemptsByRun: ReadonlyMap<string, number>;
  readonly items: ReadonlyArray<ThreadTimingItemRow>;
  readonly requests: ReadonlyArray<ThreadTimingRequestRow>;
  readonly turns: ReadonlyArray<ThreadTimingTurnRow>;
  readonly subagents: ReadonlyArray<ThreadTimingSubagentRow>;
  readonly checkpoints: ReadonlyArray<ThreadTimingCheckpointRow>;
}

export interface AnalyzedThreadTiming {
  readonly summary: ThreadTimingSummary;
  readonly detail: ThreadTimingDetail;
}

type MutableBreakdown = { -readonly [K in keyof ThreadTimingBreakdown]: number };

interface Interval {
  start: number;
  end: number;
}

interface TimelineSegment extends Interval {
  category: ThreadTimingCategory;
}

interface RunInfo {
  readonly id: string;
  readonly ordinal: number;
  readonly status: string;
  readonly provider: string | null;
  readonly model: string | null;
  readonly requestedMs: number;
  readonly startedMs: number | null;
  readonly completedMs: number | null;
  readonly attempts: number;
}

const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled", "interrupted"]);

const TOOL_ITEM_TYPES = new Set([
  "command_execution",
  "file_change",
  "file_search",
  "web_search",
  "dynamic_tool",
]);
const MODEL_ITEM_TYPES = new Set(["reasoning", "assistant_message", "proposed_plan"]);
const WAIT_ITEM_TYPES = new Set(["approval_request", "user_input_request", "secret_request"]);
const MAINTENANCE_ITEM_TYPES = new Set(["compaction", "handoff"]);

// MCP tools that block on work outside this turn (another thread, background job, PR checks)
// rather than doing in-turn work themselves.
const WAITING_TOOL_BARE_NAMES = new Set([
  "t3_thread_wait",
  "t3_background_wait",
  "watch_pull_request",
  "wait_for_generation",
]);

const MAX_LABEL_LENGTH = 240;
const MAX_RESOURCES = 20;
const MAX_ITEMS = 10;
const MAX_LIST_ENTRIES = 20;

function toMs(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function parseJsonObject(text: string | null | undefined): Record<string, unknown> {
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function getString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

function cleanLabel(value: string | null): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function boundedLabel(value: string | null): string {
  const cleaned = cleanLabel(value);
  return cleaned.length > MAX_LABEL_LENGTH ? cleaned.slice(0, MAX_LABEL_LENGTH) : cleaned;
}

function emptyBreakdown(): MutableBreakdown {
  return {
    waitingUser: 0,
    waitingExternal: 0,
    subagent: 0,
    tool: 0,
    maintenance: 0,
    model: 0,
    checkpoint: 0,
    other: 0,
    modelWait: 0,
    startup: 0,
    queue: 0,
    settle: 0,
    idle: 0,
  };
}

function nonNegativeInt(ms: number): number {
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
}

function mergeIntervals(intervals: ReadonlyArray<Interval>): Interval[] {
  const sorted = intervals
    .filter((interval) => interval.end > interval.start)
    .toSorted((a, b) => a.start - b.start);
  const merged: Interval[] = [];
  for (const current of sorted) {
    const last = merged[merged.length - 1];
    if (last && current.start <= last.end) {
      last.end = Math.max(last.end, current.end);
    } else {
      merged.push({ start: current.start, end: current.end });
    }
  }
  return merged;
}

interface WallSweepResult {
  readonly segments: ReadonlyArray<TimelineSegment>;
  readonly breakdown: MutableBreakdown;
}

/**
 * Splits [windowStart, windowEnd) into elementary segments and assigns each the first category
 * (in priority order) that covers it. Categories are mutually exclusive, so the result sums to
 * the window; uncovered time is `idle`.
 */
function sweepWall(
  windowStart: number,
  windowEnd: number,
  rawByCategory: ReadonlyMap<ThreadTimingCategory, Interval[]>,
): WallSweepResult {
  const clipped = new Map<ThreadTimingCategory, Interval[]>();
  const boundaries = new Set<number>([windowStart, windowEnd]);
  for (const [category, intervals] of rawByCategory) {
    const clippedList: Interval[] = [];
    for (const interval of intervals) {
      const start = Math.max(interval.start, windowStart);
      const end = Math.min(interval.end, windowEnd);
      if (end > start) {
        clippedList.push({ start, end });
        boundaries.add(start);
        boundaries.add(end);
      }
    }
    if (clippedList.length > 0) clipped.set(category, mergeIntervals(clippedList));
  }

  const points = [...boundaries].toSorted((a, b) => a - b);
  const breakdown = emptyBreakdown();
  const segments: TimelineSegment[] = [];
  const pointers = new Map<ThreadTimingCategory, number>();
  for (const category of THREAD_TIMING_PRIORITY) pointers.set(category, 0);

  for (let index = 0; index < points.length - 1; index++) {
    const start = points[index]!;
    const end = points[index + 1]!;
    if (end <= start) continue;
    let chosen: ThreadTimingCategory = THREAD_TIMING_IDLE;
    for (const category of THREAD_TIMING_PRIORITY) {
      const list = clipped.get(category);
      if (!list) continue;
      let pointer = pointers.get(category)!;
      while (pointer < list.length && list[pointer]!.end <= start) pointer++;
      pointers.set(category, pointer);
      const interval = list[pointer];
      if (interval && interval.start <= start && interval.end >= end) {
        chosen = category;
        break;
      }
    }
    breakdown[chosen] += end - start;
    const last = segments[segments.length - 1];
    if (last && last.category === chosen && last.end === start) last.end = end;
    else segments.push({ start, end, category: chosen });
  }

  return { segments, breakdown };
}

function intersectBreakdown(
  segments: ReadonlyArray<TimelineSegment>,
  start: number,
  end: number,
): MutableBreakdown {
  const breakdown = emptyBreakdown();
  for (const segment of segments) {
    const overlapStart = Math.max(segment.start, start);
    const overlapEnd = Math.min(segment.end, end);
    if (overlapEnd > overlapStart) breakdown[segment.category] += overlapEnd - overlapStart;
  }
  return breakdown;
}

function isWaitingToolName(toolName: string | null): boolean {
  if (!toolName) return false;
  const bare = toolName.split("__").at(-1) ?? toolName;
  return WAITING_TOOL_BARE_NAMES.has(bare);
}

function itemCategory(item: ThreadTimingItemRow): ThreadTimingCategory | null {
  if (item.type === "user_message") return null;
  if (WAIT_ITEM_TYPES.has(item.type)) return "waitingUser";
  if (item.type === "dynamic_tool" && isWaitingToolName(item.toolName)) return "waitingExternal";
  if (item.type === "subagent") return "subagent";
  if (TOOL_ITEM_TYPES.has(item.type)) return "tool";
  if (MAINTENANCE_ITEM_TYPES.has(item.type)) return "maintenance";
  if (MODEL_ITEM_TYPES.has(item.type)) return "model";
  if (item.type === "checkpoint") return "checkpoint";
  return "other";
}

function itemLabel(item: ThreadTimingItemRow): string {
  switch (item.type) {
    case "command_execution":
      return boundedLabel(item.input) || boundedLabel(item.description);
    case "dynamic_tool":
      return boundedLabel(item.toolName);
    case "file_change":
      return boundedLabel(item.fileName);
    case "web_search":
      return boundedLabel(item.patterns);
    case "file_search":
      return boundedLabel(item.input) || boundedLabel(item.title);
    case "subagent":
      return boundedLabel(item.title);
    default:
      return boundedLabel(item.title);
  }
}

function toolResourceKey(item: ThreadTimingItemRow): string {
  if (item.type === "dynamic_tool") {
    return boundedLabel(item.toolName) || "dynamic_tool";
  }
  return item.type;
}

interface MutableResource {
  ms: number;
  count: number;
}

function bumpResource(map: Map<string, MutableResource>, key: string, ms: number): void {
  const bucket = map.get(key) ?? { ms: 0, count: 0 };
  bucket.ms += ms;
  bucket.count += 1;
  map.set(key, bucket);
}

function sortedResources(map: ReadonlyMap<string, MutableResource>): ThreadTimingResource[] {
  return [...map.entries()]
    .map(([key, bucket]) => ({
      key,
      ms: nonNegativeInt(bucket.ms),
      count: bucket.count,
    }))
    .toSorted((a, b) => b.ms - a.ms || a.key.localeCompare(b.key))
    .slice(0, MAX_RESOURCES);
}

export function analyzeThreadTiming(
  source: ThreadTimingSource,
  nowMs: number,
  options: { readonly includeTimeline?: boolean } = {},
): AnalyzedThreadTiming {
  const { thread } = source;
  const threadPayload = parseJsonObject(thread.payloadJson);

  const runs: RunInfo[] = source.runs.map((row) => {
    const payload = parseJsonObject(row.payloadJson);
    const modelSelection = payload.modelSelection;
    const model =
      modelSelection && typeof modelSelection === "object"
        ? getString(modelSelection as Record<string, unknown>, "model")
        : null;
    return {
      id: row.id,
      ordinal: row.ordinal,
      status: row.status,
      provider: getString(payload, "providerInstanceId") ?? (thread.defaultProvider || null),
      model,
      requestedMs: toMs(row.requestedAt) ?? 0,
      startedMs: toMs(getString(payload, "startedAt")),
      completedMs: toMs(row.completedAt) ?? toMs(getString(payload, "completedAt")),
      attempts: source.attemptsByRun.get(row.id) ?? 1,
    };
  });

  const firstRunStart = runs.reduce(
    (min, run) => (run.requestedMs > 0 ? Math.min(min, run.requestedMs) : min),
    Infinity,
  );
  const createdAtMs =
    toMs(thread.createdAt) ?? (Number.isFinite(firstRunStart) ? firstRunStart : 0);
  const itemStarts = source.items
    .map((item) => toMs(item.startedAt))
    .filter((ms): ms is number => ms !== null);
  const windowStartMs = Math.min(
    createdAtMs,
    Number.isFinite(firstRunStart) ? firstRunStart : createdAtMs,
    ...itemStarts,
  );

  const settledAtMs = toMs(getString(threadPayload, "settledAt"));
  const hasActiveRun = runs.some(
    (run) => run.completedMs === null && !TERMINAL_STATUSES.has(run.status),
  );

  let lastActivityMs = windowStartMs;
  const bumpActivity = (ms: number | null) => {
    if (ms !== null && Number.isFinite(ms)) lastActivityMs = Math.max(lastActivityMs, ms);
  };
  for (const run of runs) {
    bumpActivity(run.requestedMs);
    bumpActivity(run.startedMs);
    bumpActivity(run.completedMs);
  }
  for (const item of source.items) {
    bumpActivity(toMs(item.startedAt));
    bumpActivity(toMs(item.completedAt));
    bumpActivity(toMs(item.updatedAt));
  }
  for (const request of source.requests) {
    bumpActivity(toMs(request.createdAt));
    bumpActivity(toMs(request.resolvedAt));
  }
  for (const turn of source.turns) {
    bumpActivity(toMs(turn.startedAt));
    bumpActivity(toMs(turn.completedAt));
  }
  for (const subagent of source.subagents) {
    bumpActivity(toMs(subagent.startedAt));
    bumpActivity(toMs(subagent.completedAt));
    bumpActivity(toMs(subagent.updatedAt));
  }
  for (const checkpoint of source.checkpoints) bumpActivity(toMs(checkpoint.capturedAt));

  // Auto-settlement can stamp `settledAt` days after the last work (the configured auto-settle
  // delay). The window covers real activity only; a still-running thread extends to now.
  const updatedAtMs = toMs(thread.updatedAt);
  const activityEndMs =
    lastActivityMs > windowStartMs ? lastActivityMs : (updatedAtMs ?? lastActivityMs);
  const windowEndMs = Math.max(activityEndMs, hasActiveRun ? nowMs : activityEndMs, windowStartMs);

  const raw = new Map<ThreadTimingCategory, Interval[]>();
  const add = (category: ThreadTimingCategory, start: number | null, end: number | null) => {
    if (start === null || end === null) return;
    const safeStart = Math.max(start, windowStartMs);
    const safeEnd = Math.min(Math.max(end, safeStart), windowEndMs);
    if (safeEnd <= safeStart) return;
    const list = raw.get(category) ?? [];
    list.push({ start: safeStart, end: safeEnd });
    raw.set(category, list);
  };

  const runOrdinalById = new Map(runs.map((run) => [run.id, run.ordinal]));
  const resourceByType = new Map<string, MutableResource>();
  const resourceByTool = new Map<string, MutableResource>();
  const slowestItems: Array<ThreadTimingSlowItem & { readonly sortMs: number }> = [];

  for (const item of source.items) {
    const startMs = toMs(item.startedAt) ?? toMs(item.updatedAt);
    if (startMs === null) continue;
    const completedMs = toMs(item.completedAt);
    const fallbackEnd =
      item.status === "running" ? Math.min(nowMs, windowEndMs) : (toMs(item.updatedAt) ?? startMs);
    const endMs = Math.max(startMs, completedMs ?? fallbackEnd);
    const durationMs = endMs - startMs;

    const category = itemCategory(item);
    if (category === null) continue;
    add(category, startMs, endMs);

    if (!WAIT_ITEM_TYPES.has(item.type)) {
      bumpResource(resourceByType, item.type, durationMs);
      if (category === "tool") bumpResource(resourceByTool, toolResourceKey(item), durationMs);
      if (durationMs >= 1000) {
        const runOrdinal = item.runId === null ? null : (runOrdinalById.get(item.runId) ?? null);
        slowestItems.push({
          sortMs: durationMs,
          id: item.id,
          ms: nonNegativeInt(durationMs),
          type: item.type,
          label: itemLabel(item),
          status: item.status,
          runOrdinal,
        });
      }
    }
  }

  const waits: ThreadTimingWait[] = [];
  for (const request of source.requests) {
    const startMs = toMs(request.createdAt);
    if (startMs === null) continue;
    const endMs = toMs(request.resolvedAt) ?? (request.status === "pending" ? nowMs : startMs);
    const ms = Math.max(0, endMs - startMs);
    add("waitingUser", startMs, endMs);
    waits.push({
      id: request.id,
      kind: request.kind,
      status: request.status,
      startMs: nonNegativeInt(startMs),
      endMs: nonNegativeInt(endMs),
      ms: nonNegativeInt(ms),
    });
  }

  for (const turn of source.turns) {
    const startMs = toMs(turn.startedAt);
    if (startMs === null) continue;
    const endMs = toMs(turn.completedAt) ?? (TERMINAL_STATUSES.has(turn.status) ? startMs : nowMs);
    add("modelWait", startMs, endMs);
  }

  const subagents: ThreadTimingSubagent[] = [];
  for (const subagent of source.subagents) {
    const startMs = toMs(subagent.startedAt);
    if (startMs === null) continue;
    const endMs =
      toMs(subagent.completedAt) ??
      (TERMINAL_STATUSES.has(subagent.status) ? (toMs(subagent.updatedAt) ?? startMs) : nowMs);
    const ms = Math.max(0, endMs - startMs);
    add("subagent", startMs, endMs);
    subagents.push({
      id: subagent.id,
      title: boundedLabel(subagent.title),
      status: subagent.status,
      origin: subagent.origin,
      startMs: nonNegativeInt(startMs),
      endMs: nonNegativeInt(endMs),
      ms: nonNegativeInt(ms),
    });
  }

  const checkpointByRun = new Map<string, number>();
  for (const checkpoint of source.checkpoints) {
    const capturedMs = toMs(checkpoint.capturedAt);
    if (capturedMs === null || !checkpoint.runId) continue;
    const existing = checkpointByRun.get(checkpoint.runId);
    if (existing === undefined || capturedMs < existing) {
      checkpointByRun.set(checkpoint.runId, capturedMs);
    }
  }

  for (const run of runs) {
    if (run.startedMs !== null) {
      const activeEnd =
        run.completedMs ?? (TERMINAL_STATUSES.has(run.status) ? run.startedMs : nowMs);
      add("startup", run.startedMs, activeEnd);
    }
    const queueEnd = run.startedMs ?? (TERMINAL_STATUSES.has(run.status) ? run.requestedMs : nowMs);
    add("queue", run.requestedMs, queueEnd);
    if (run.completedMs !== null) {
      const capturedMs = checkpointByRun.get(run.id);
      if (capturedMs !== undefined && capturedMs > run.completedMs) {
        add("settle", run.completedMs, capturedMs);
      }
    }
  }

  const { segments, breakdown } = sweepWall(windowStartMs, windowEndMs, raw);

  let activeMs = 0;
  for (const category of THREAD_TIMING_PRIORITY) activeMs += breakdown[category];
  const wallTotalMs = Math.max(0, windowEndMs - windowStartMs);

  const runsBreakdown: ThreadTimingRun[] = runs.map((run) => {
    const startedMs = run.startedMs;
    const activeEnd =
      startedMs === null
        ? 0
        : (run.completedMs ??
          (TERMINAL_STATUSES.has(run.status) ? startedMs : Math.min(nowMs, windowEndMs)));
    const queueEnd =
      startedMs ??
      (TERMINAL_STATUSES.has(run.status) ? run.requestedMs : Math.min(nowMs, windowEndMs));
    const buckets =
      startedMs === null || activeEnd <= startedMs
        ? emptyBreakdown()
        : intersectBreakdown(segments, startedMs, activeEnd);
    for (const category of Object.keys(buckets) as ThreadTimingCategory[]) {
      buckets[category] = nonNegativeInt(buckets[category]);
    }
    return {
      ordinal: run.ordinal,
      status: run.status,
      provider: run.provider,
      model: run.model,
      requestedMs: nonNegativeInt(run.requestedMs),
      startedMs: startedMs === null ? null : nonNegativeInt(startedMs),
      completedMs: run.completedMs === null ? null : nonNegativeInt(run.completedMs),
      queueMs: nonNegativeInt(Math.max(0, queueEnd - run.requestedMs)),
      activeMs: nonNegativeInt(Math.max(0, activeEnd - (startedMs ?? activeEnd))),
      attempts: run.attempts,
      breakdown: buckets,
    };
  });

  for (const category of Object.keys(breakdown) as ThreadTimingCategory[]) {
    breakdown[category] = nonNegativeInt(breakdown[category]);
  }

  const model = runs.find((run) => run.model !== null)?.model ?? null;
  const summary: ThreadTimingSummary = {
    threadId: ThreadId.make(thread.threadId),
    title: thread.title,
    provider: thread.defaultProvider || null,
    model,
    active: hasActiveRun,
    windowStartMs: nonNegativeInt(windowStartMs),
    windowEndMs: nonNegativeInt(windowEndMs),
    wallTotalMs: nonNegativeInt(wallTotalMs),
    activeMs: nonNegativeInt(activeMs),
    idleMs: nonNegativeInt(breakdown.idle),
    runCount: runs.length,
    breakdown,
  };

  const waitTotalMs = waits.reduce((sum, wait) => sum + wait.ms, 0);
  const subagentTotalMs = subagents.reduce((sum, subagent) => sum + subagent.ms, 0);

  const detail: ThreadTimingDetail = {
    summary,
    settledAtMs: settledAtMs === null ? null : nonNegativeInt(settledAtMs),
    deleted: getString(threadPayload, "deletedAt") !== null,
    resourceByType: sortedResources(resourceByType),
    resourceByTool: sortedResources(resourceByTool),
    slowestItems: slowestItems
      .toSorted((a, b) => b.sortMs - a.sortMs)
      .slice(0, MAX_ITEMS)
      .map(({ sortMs: _sortMs, ...item }) => item),
    waits: waits.toSorted((a, b) => b.ms - a.ms).slice(0, MAX_LIST_ENTRIES),
    waitCount: waits.length,
    waitTotalMs: nonNegativeInt(waitTotalMs),
    subagents: subagents.toSorted((a, b) => b.ms - a.ms).slice(0, MAX_LIST_ENTRIES),
    subagentCount: subagents.length,
    subagentTotalMs: nonNegativeInt(subagentTotalMs),
    runs: runsBreakdown,
    ...(options.includeTimeline === true
      ? {
          timeline: segments
            .filter((segment) => segment.category !== THREAD_TIMING_IDLE)
            .map((segment) => ({
              startMs: nonNegativeInt(segment.start),
              endMs: nonNegativeInt(segment.end),
              category: segment.category as Exclude<ThreadTimingCategory, "idle">,
            })),
        }
      : {}),
  };

  return { summary, detail };
}
