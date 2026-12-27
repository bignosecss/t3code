import { describe, expect, it } from "vite-plus/test";

import { gitGraphIncomingLanePath, gitGraphLanePath, gitGraphLaneX } from "./gitGraphGeometry.ts";

describe("gitGraphGeometry", () => {
  it("places lane centers one lane width apart with half a lane of padding", () => {
    expect([0, 1, 2, 5].map(gitGraphLaneX)).toEqual([7, 21, 35, 77]);
  });

  it("draws a vertical path for the same lane", () => {
    expect(gitGraphLanePath(0, 0)).toBe("M7 14V28");
  });

  it.each([
    ["right adjacent lane", 0, 1, "M7 14H7A14 14 0 0 1 21 28"],
    ["right distant lane", 0, 2, "M7 14H21A14 14 0 0 1 35 28"],
    ["left adjacent lane", 1, 0, "M21 14H21A14 14 0 0 0 7 28"],
    ["left distant lane", 2, 0, "M35 14H21A14 14 0 0 0 7 28"],
  ])("curves into the %s with a vertical tangent at the row bottom", (_name, from, to, path) => {
    expect(gitGraphLanePath(from, to)).toBe(path);
  });

  it.each([
    ["same lane", 0, 0, "M7 0V14"],
    ["adjacent lane on the right", 1, 0, "M21 0A14 14 0 0 1 7 14"],
    ["distant lane on the right", 2, 0, "M35 0A14 14 0 0 1 21 14H7"],
    ["lane on the left", 0, 1, "M7 0A14 14 0 0 0 21 14"],
  ])("merges from the top of the %s into the node center", (_name, from, to, path) => {
    expect(gitGraphIncomingLanePath(from, to)).toBe(path);
  });
});
