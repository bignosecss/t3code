import type { VcsGraphCommit } from "@t3tools/contracts/git";

// Commits precede their parents (`git log --date-order`). A lane carries a pending edge; merging
// edges keep their own lane until the parent row so curves always land on the lower-index node.
export function layoutGitGraph<T extends Pick<VcsGraphCommit, "sha" | "parents">>(
  commits: readonly T[],
) {
  const visible = new Set(commits.map((commit) => commit.sha));
  const lanes: Array<string | null> = [];
  const freeLane = () => {
    const index = lanes.indexOf(null);
    return index === -1 ? lanes.length : index;
  };
  const allocateAtOrAfter = (from: number) => {
    if (lanes[from] === null || lanes[from] === undefined) return from;
    for (let index = from + 1; index < lanes.length; index++) {
      if (lanes[index] === null) return index;
    }
    return lanes.length;
  };
  let maxLanes = 0;
  const rows = commits.map((commit) => {
    const inputLanes: number[] = [];
    lanes.forEach((sha, index) => {
      if (sha === commit.sha) inputLanes.push(index);
    });
    const incoming = inputLanes.length > 0;
    const lane = incoming ? inputLanes[0]! : freeLane();
    const incomingExtra = incoming ? inputLanes.slice(1) : [];
    for (const index of inputLanes) lanes[index] = null;
    if (!incoming) lanes[lane] = null;
    const passing: number[] = [];
    lanes.forEach((sha, index) => {
      if (sha !== null) passing.push(index);
    });
    const outgoing: number[] = [];
    for (const parent of commit.parents) {
      if (!visible.has(parent)) continue;
      const existing = lanes.indexOf(parent);
      if (existing !== -1) {
        if (existing >= lane) {
          outgoing.push(existing);
        } else {
          const duplicate = allocateAtOrAfter(lane);
          lanes[duplicate] = parent;
          outgoing.push(duplicate);
        }
        continue;
      }
      const target = allocateAtOrAfter(lane);
      lanes[target] = parent;
      outgoing.push(target);
    }
    maxLanes = Math.max(maxLanes, lanes.length);
    while (lanes.at(-1) === null) lanes.pop();
    return { commit, lane, passing, incoming, incomingExtra, outgoing };
  });
  return { rows, maxLanes };
}
