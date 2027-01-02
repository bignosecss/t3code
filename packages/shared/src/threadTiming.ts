import type { ThreadTimingBreakdown, ThreadTimingCategory } from "@t3tools/contracts/threadTiming";

/** Visual groups for the stacked bar, in stack order. */
export const THREAD_TIMING_GROUPS = [
  "tool",
  "model",
  "waitingAgents",
  "waitingUser",
  "overhead",
  "idle",
] as const;

export type ThreadTimingGroup = (typeof THREAD_TIMING_GROUPS)[number];

export function threadTimingGroupOf(category: ThreadTimingCategory): ThreadTimingGroup {
  for (const group of THREAD_TIMING_GROUPS) {
    if (
      (THREAD_TIMING_GROUP_CATEGORIES[group] as ReadonlyArray<ThreadTimingCategory>).includes(
        category,
      )
    ) {
      return group;
    }
  }
  return "overhead";
}

export const THREAD_TIMING_GROUP_CATEGORIES = {
  tool: ["tool"],
  model: ["model", "modelWait"],
  waitingAgents: ["waitingExternal", "subagent"],
  waitingUser: ["waitingUser"],
  overhead: ["queue", "startup", "settle", "checkpoint", "maintenance", "other"],
  idle: ["idle"],
} as const satisfies Record<ThreadTimingGroup, ReadonlyArray<ThreadTimingCategory>>;

function threadTimingGroupMs(breakdown: ThreadTimingBreakdown, group: ThreadTimingGroup): number {
  let total = 0;
  for (const category of THREAD_TIMING_GROUP_CATEGORIES[group]) {
    total += breakdown[category];
  }
  return total;
}

export interface ThreadTimingSegment {
  readonly group: ThreadTimingGroup;
  readonly ms: number;
  readonly share: number;
}

/** Positive groups in stack order, with shares of `totalMs` (wall for a summary, active for a run). */
export function threadTimingSegments(
  breakdown: ThreadTimingBreakdown,
  totalMs: number,
): ReadonlyArray<ThreadTimingSegment> {
  const denominator = totalMs > 0 ? totalMs : 1;
  const segments: ThreadTimingSegment[] = [];
  for (const group of THREAD_TIMING_GROUPS) {
    const ms = threadTimingGroupMs(breakdown, group);
    if (ms > 0) segments.push({ group, ms, share: ms / denominator });
  }
  return segments;
}
