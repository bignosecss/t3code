import type { ThreadTimingGroup } from "@t3tools/shared/threadTiming";

/**
 * Theme-aware chart marks. Under bdesign these resolve to the semantic brand roles
 * (plum focus, brand pink action, info, warning, success) plus two neutral steps; under
 * other themes the same runtime roles keep the page legible.
 */
export const GROUP_FILL: Record<ThreadTimingGroup, string> = {
  tool: "var(--info)",
  model: "var(--ring)",
  waitingAgents: "var(--success)",
  waitingUser: "var(--warning)",
  overhead: "var(--secondary-label)",
  idle: "color-mix(in srgb, var(--muted-foreground) 22%, transparent)",
};

export const PROGRESS_DOT = "var(--success)";

export function statusTextClass(status: string): string {
  switch (status) {
    case "failed":
      return "text-error-foreground";
    case "interrupted":
      return "text-warning-foreground";
    case "cancelled":
      return "text-muted-foreground";
    case "running":
      return "text-foreground";
    case "queued":
    case "pending":
    case "waiting":
    case "starting":
      return "text-info-foreground";
    default:
      return "text-muted-foreground";
  }
}
