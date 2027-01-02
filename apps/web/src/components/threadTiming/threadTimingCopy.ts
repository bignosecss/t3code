import type { ThreadTimingCategory } from "@t3tools/contracts/threadTiming";
import type { ThreadTimingGroup } from "@t3tools/shared/threadTiming";
import { msg } from "gt-react";

export const CATEGORY_LABELS: Record<ThreadTimingCategory, string> = {
  waitingUser: msg("Waiting for you"),
  waitingExternal: msg("Waiting on threads/background"),
  subagent: msg("Waiting on subagents"),
  tool: msg("Tool execution"),
  maintenance: msg("Context maintenance"),
  model: msg("Model output"),
  checkpoint: msg("Checkpoints"),
  other: msg("Other events"),
  modelWait: msg("Waiting for model"),
  startup: msg("Run startup"),
  queue: msg("Queued"),
  settle: msg("Settle tail"),
  idle: msg("Idle"),
};

export const GROUP_LABELS: Record<ThreadTimingGroup, string> = {
  tool: msg("Tool execution"),
  model: msg("Model inference"),
  waitingAgents: msg("Waiting on agents"),
  waitingUser: msg("Waiting for you"),
  overhead: msg("Overhead & other"),
  idle: msg("Idle"),
};

export const GROUP_DESCRIPTIONS: Record<ThreadTimingGroup, string> = {
  tool: msg("Commands, file edits, searches and MCP tools."),
  model: msg("Streamed output and gaps waiting for the model inside a provider turn."),
  waitingAgents: msg("Subagents, other threads, background jobs and PR checks."),
  waitingUser: msg("Approvals, questions and secret requests waiting for you."),
  overhead: msg("Queueing, startup, checkpoints, settle tail and maintenance."),
  idle: msg("Time between runs with no agent activity."),
};

export const STATUS_LABELS: Record<string, string> = {
  completed: msg("Completed"),
  running: msg("Running"),
  failed: msg("Failed"),
  cancelled: msg("Cancelled"),
  interrupted: msg("Interrupted"),
  queued: msg("Queued"),
  pending: msg("Pending"),
  waiting: msg("Waiting"),
  starting: msg("Starting"),
  resolved: msg("Resolved"),
  expired: msg("Expired"),
};

export const ITEM_TYPE_LABELS: Record<string, string> = {
  command_execution: msg("Command"),
  dynamic_tool: msg("Tool call"),
  file_change: msg("File change"),
  file_search: msg("File search"),
  web_search: msg("Web search"),
  reasoning: msg("Reasoning"),
  assistant_message: msg("Assistant output"),
  proposed_plan: msg("Plan"),
  subagent: msg("Subagent"),
  compaction: msg("Compaction"),
  handoff: msg("Handoff"),
  checkpoint: msg("Checkpoint"),
  approval_request: msg("Approval request"),
  user_input_request: msg("Question"),
  secret_request: msg("Secret request"),
};

export const TOOL_TYPE_LABELS: Record<string, string> = {
  command_execution: msg("Command"),
  file_change: msg("File change"),
  file_search: msg("File search"),
  web_search: msg("Web search"),
  dynamic_tool: msg("MCP tool"),
};

export const WAIT_KIND_LABELS: Record<string, string> = {
  user_input: msg("Question"),
  command: msg("Approval"),
};

export const VIEW_LABELS = {
  ledger: msg("Ledger"),
  diagnosis: msg("Diagnosis"),
  timeline: msg("Timeline"),
} as const;

export function resolveLabel(
  table: Readonly<Record<string, string>>,
  key: string,
  resolve: (text: string) => string,
): string {
  const label = table[key];
  return label === undefined ? key : resolve(label);
}
