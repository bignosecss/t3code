import { THREAD_TIMING_CATEGORIES } from "@t3tools/contracts/threadTiming";
import { describe, expect, it } from "vite-plus/test";

import {
  THREAD_TIMING_GROUPS,
  THREAD_TIMING_GROUP_CATEGORIES,
  threadTimingSegments,
} from "./threadTiming.ts";

describe("thread timing groups", () => {
  it("partitions every category into exactly one group", () => {
    const assigned = THREAD_TIMING_GROUPS.flatMap((group) => THREAD_TIMING_GROUP_CATEGORIES[group]);
    expect(assigned.toSorted()).toEqual([...THREAD_TIMING_CATEGORIES].toSorted());
    expect(new Set(assigned).size).toBe(THREAD_TIMING_CATEGORIES.length);
  });

  it("sums category milliseconds into stack-ordered segments", () => {
    const breakdown = {
      waitingUser: 1_000,
      waitingExternal: 2_000,
      subagent: 3_000,
      tool: 4_000,
      maintenance: 5_000,
      model: 6_000,
      checkpoint: 7_000,
      other: 8_000,
      modelWait: 9_000,
      startup: 10_000,
      queue: 11_000,
      settle: 12_000,
      idle: 13_000,
    };
    const wallTotal = 91_000;
    const segments = threadTimingSegments(breakdown, wallTotal);
    expect(segments).toEqual([
      { group: "tool", ms: 4_000, share: 4_000 / 91_000 },
      { group: "model", ms: 15_000, share: 15_000 / 91_000 },
      { group: "waitingAgents", ms: 5_000, share: 5_000 / 91_000 },
      { group: "waitingUser", ms: 1_000, share: 1_000 / 91_000 },
      { group: "overhead", ms: 53_000, share: 53_000 / 91_000 },
      { group: "idle", ms: 13_000, share: 13_000 / 91_000 },
    ]);
    expect(segments.reduce((sum, segment) => sum + segment.share, 0)).toBeCloseTo(1, 10);
  });

  it("leaves zero groups out of the segment list", () => {
    const segments = threadTimingSegments(
      {
        waitingUser: 0,
        waitingExternal: 0,
        subagent: 0,
        tool: 500,
        maintenance: 0,
        model: 0,
        checkpoint: 0,
        other: 0,
        modelWait: 0,
        startup: 0,
        queue: 0,
        settle: 0,
        idle: 1_500,
      },
      2_000,
    );
    expect(segments).toEqual([
      { group: "tool", ms: 500, share: 0.25 },
      { group: "idle", ms: 1_500, share: 0.75 },
    ]);
  });
});
