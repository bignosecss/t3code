import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_TIMING_DAYS,
  parseThreadTimingSearch,
  selectTimingEnvironment,
  timingSearchFor,
} from "./threadTiming.logic";

describe("parseThreadTimingSearch", () => {
  it("defaults days and drops blank or non-string params", () => {
    expect(parseThreadTimingSearch({})).toEqual({ days: DEFAULT_TIMING_DAYS });
    expect(parseThreadTimingSearch({ env: "  ", thread: 12 })).toEqual({
      days: DEFAULT_TIMING_DAYS,
    });
  });

  it("keeps valid days and trimmed env/thread params", () => {
    expect(
      parseThreadTimingSearch({
        days: "30",
        env: " env-1 ",
        thread: " thread-1 ",
        view: "timeline",
      }),
    ).toEqual({
      days: 30,
      env: "env-1",
      thread: "thread-1",
      view: "timeline",
    });
    expect(parseThreadTimingSearch({ days: 7, view: "nope" })).toEqual({ days: 7 });
  });

  it("falls back to the default for an unsupported days value", () => {
    expect(parseThreadTimingSearch({ days: "21" })).toEqual({ days: DEFAULT_TIMING_DAYS });
    expect(parseThreadTimingSearch({ days: "abc" })).toEqual({ days: DEFAULT_TIMING_DAYS });
  });

  it("caps overlong params", () => {
    const parsed = parseThreadTimingSearch({ thread: "x".repeat(300) });
    expect(parsed.thread).toHaveLength(200);
  });
});

describe("selectTimingEnvironment", () => {
  const envA = EnvironmentId.make("env-a");
  const envB = EnvironmentId.make("env-b");

  it("prefers an explicitly requested connected environment", () => {
    expect(selectTimingEnvironment([envA, envB], envB, envA)).toBe(envB);
  });

  it("falls back to primary, then the first connected environment", () => {
    expect(selectTimingEnvironment([envA, envB], "env-missing", envB)).toBe(envB);
    expect(selectTimingEnvironment([envA, envB], "env-missing", null)).toBe(envA);
    expect(selectTimingEnvironment([], "env-a", envA)).toBeNull();
  });
});

describe("timingSearchFor", () => {
  it("omits absent params and defaults days", () => {
    expect(timingSearchFor({ env: "env-1" })).toEqual({ env: "env-1", days: 14 });
    expect(timingSearchFor({ thread: "thread-1", days: 7 })).toEqual({
      thread: "thread-1",
      days: 7,
    });
    expect(timingSearchFor({ env: "env-1", view: "diagnosis" })).toEqual({
      env: "env-1",
      days: 14,
      view: "diagnosis",
    });
  });
});
