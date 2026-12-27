export const GIT_GRAPH_ROW_HEIGHT = 28;
export const GIT_GRAPH_LANE_WIDTH = 14;
export const GIT_GRAPH_MID_Y = GIT_GRAPH_ROW_HEIGHT / 2;

const LANE_CHANGE_RADIUS = GIT_GRAPH_LANE_WIDTH;

export const gitGraphLaneX = (lane: number) =>
  GIT_GRAPH_LANE_WIDTH / 2 + lane * GIT_GRAPH_LANE_WIDTH;

// Lane changes leave the node horizontally and land vertically through a quarter circle of lane width.
export function gitGraphLanePath(fromLane: number, toLane: number): string {
  const fromX = gitGraphLaneX(fromLane);
  const toX = gitGraphLaneX(toLane);
  if (fromX === toX) {
    return `M${fromX} ${GIT_GRAPH_MID_Y}V${GIT_GRAPH_ROW_HEIGHT}`;
  }
  const direction = toX > fromX ? 1 : -1;
  const radius = Math.min(LANE_CHANGE_RADIUS, GIT_GRAPH_MID_Y, Math.abs(toX - fromX));
  const arcEndY = GIT_GRAPH_MID_Y + radius;
  const horizontalEnd = toX - direction * radius;
  const verticalEnd = arcEndY < GIT_GRAPH_ROW_HEIGHT ? `V${GIT_GRAPH_ROW_HEIGHT}` : "";
  return `M${fromX} ${GIT_GRAPH_MID_Y}H${horizontalEnd}A${radius} ${radius} 0 0 ${direction > 0 ? 1 : 0} ${toX} ${arcEndY}${verticalEnd}`;
}

// A merging lane enters from the row top and lands horizontally on the lower-index node center.
export function gitGraphIncomingLanePath(fromLane: number, toLane: number): string {
  const fromX = gitGraphLaneX(fromLane);
  const toX = gitGraphLaneX(toLane);
  if (fromX === toX) {
    return `M${fromX} 0V${GIT_GRAPH_MID_Y}`;
  }
  const direction = toX > fromX ? 1 : -1;
  const radius = Math.min(LANE_CHANGE_RADIUS, GIT_GRAPH_MID_Y, Math.abs(toX - fromX));
  const arcEndX = fromX + direction * radius;
  const horizontalEnd = arcEndX === toX ? "" : `H${toX}`;
  const verticalEnd = radius < GIT_GRAPH_MID_Y ? `V${GIT_GRAPH_MID_Y}` : "";
  return `M${fromX} 0A${radius} ${radius} 0 0 ${direction > 0 ? 0 : 1} ${arcEndX} ${radius}${verticalEnd}${horizontalEnd}`;
}
