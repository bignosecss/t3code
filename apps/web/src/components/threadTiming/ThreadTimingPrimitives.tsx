import type {
  ThreadTimingBreakdown,
  ThreadTimingDetail,
  ThreadTimingRun,
  ThreadTimingSlowItem,
  ThreadTimingSummary,
  ThreadTimingTimelineSegment,
} from "@t3tools/contracts/threadTiming";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import {
  THREAD_TIMING_GROUP_CATEGORIES,
  threadTimingGroupOf,
  threadTimingSegments,
  type ThreadTimingGroup,
} from "@t3tools/shared/threadTiming";
import { formatPercent } from "@t3tools/shared/usageFormat";
import { T, plural, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  CATEGORY_LABELS,
  GROUP_LABELS,
  ITEM_TYPE_LABELS,
  resolveLabel,
  STATUS_LABELS,
  TOOL_TYPE_LABELS,
  WAIT_KIND_LABELS,
} from "./threadTimingCopy";
import { GROUP_FILL, PROGRESS_DOT, statusTextClass } from "./threadTimingPalette";

function StatusText({ status }: { readonly status: string }) {
  const m = useMessages();
  return (
    <span className={cn("text-xs", statusTextClass(status))}>
      {resolveLabel(STATUS_LABELS, status, m)}
    </span>
  );
}

function BarSegments({
  breakdown,
  totalMs,
}: {
  breakdown: ThreadTimingBreakdown;
  totalMs: number;
}) {
  const segments = threadTimingSegments(breakdown, totalMs);
  if (segments.length === 0) return null;
  return (
    <>
      {segments.map((segment) => (
        <span
          key={segment.group}
          className="block h-full min-w-0.5 shrink rounded-full"
          style={{
            flexGrow: segment.share,
            flexBasis: 0,
            backgroundColor: GROUP_FILL[segment.group],
          }}
        />
      ))}
    </>
  );
}

export function TimingBar({
  breakdown,
  totalMs,
  height = "sm",
  tooltip = true,
}: {
  readonly breakdown: ThreadTimingBreakdown;
  readonly totalMs: number;
  readonly height?: "xs" | "sm" | "md";
  readonly tooltip?: boolean;
}) {
  const m = useMessages();
  const heightClass = height === "xs" ? "h-1" : height === "sm" ? "h-1.5" : "h-2.5";
  const segments = threadTimingSegments(breakdown, totalMs);
  const summary = segments
    .map((segment) => `${m(GROUP_LABELS[segment.group])} ${formatPercent(segment.share, 0)}`)
    .join(", ");
  if (segments.length === 0) {
    return <div className={cn("w-full rounded-full bg-muted", heightClass)} />;
  }
  if (!tooltip) {
    return (
      <div
        role="img"
        aria-label={summary}
        className={cn("flex w-full items-center gap-0.5", heightClass)}
      >
        <BarSegments breakdown={breakdown} totalMs={totalMs} />
      </div>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            role="img"
            aria-label={summary}
            className={cn("flex w-full items-center gap-0.5", heightClass)}
          />
        }
      >
        <BarSegments breakdown={breakdown} totalMs={totalMs} />
      </TooltipTrigger>
      <TooltipPopup side="top">
        <div className="flex flex-col gap-1">
          {segments.map((segment) => (
            <span key={segment.group} className="flex items-center justify-between gap-5">
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: GROUP_FILL[segment.group] }}
                />
                {m(GROUP_LABELS[segment.group])}
              </span>
              <span className="tabular-nums">
                {formatDuration(segment.ms, m)} · {formatPercent(segment.share, 1)}
              </span>
            </span>
          ))}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

function groupDetail(
  group: ThreadTimingGroup,
  breakdown: ThreadTimingBreakdown,
  resolve: ReturnType<typeof useMessages>,
): string | null {
  if (group === "idle" || group === "tool" || group === "waitingUser") return null;
  const present = THREAD_TIMING_GROUP_CATEGORIES[group].filter(
    (category) => breakdown[category] > 0,
  );
  if (present.length <= 1) return null;
  return present
    .map(
      (category) =>
        `${resolve(CATEGORY_LABELS[category])} ${formatDuration(breakdown[category], resolve)}`,
    )
    .join(" · ");
}

export function TimingLegend({
  breakdown,
  wallTotalMs,
  activeMs,
}: {
  readonly breakdown: ThreadTimingBreakdown;
  readonly wallTotalMs: number;
  readonly activeMs: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const wallTotal = Math.max(wallTotalMs, 1);
  const activeTotal = Math.max(activeMs, 1);
  const present = threadTimingSegments(breakdown, wallTotalMs);
  return (
    <table className="w-full border-collapse text-xs">
      <thead>
        <tr className="border-b border-border/70 text-left text-2xs text-muted-foreground">
          <th className="py-1.5 pr-3 font-semibold">
            <T>Category</T>
          </th>
          <th className="px-2 py-1.5 text-right font-semibold">
            <T>Duration</T>
          </th>
          <th className="py-1.5 pl-2 text-right font-semibold">
            <T>Share</T>
          </th>
        </tr>
      </thead>
      <tbody>
        {present.map((segment) => {
          const detail = groupDetail(segment.group, breakdown, m);
          return (
            <tr key={segment.group} className="border-b border-border/50 align-top last:border-0">
              <td className="py-2 pr-3">
                <div className="flex items-start gap-2">
                  <span
                    aria-hidden
                    className="mt-1.5 size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: GROUP_FILL[segment.group] }}
                  />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium text-foreground">
                      {m(GROUP_LABELS[segment.group])}
                    </span>
                    {detail === null ? null : (
                      <span className="text-2xs text-muted-foreground">{detail}</span>
                    )}
                  </div>
                </div>
              </td>
              <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                {formatDuration(segment.ms, m)}
              </td>
              <td className="py-2 pl-2 text-right whitespace-nowrap text-muted-foreground tabular-nums">
                {segment.group === "idle"
                  ? gt`${{ share: formatPercent(segment.ms / wallTotal, 0) }} wall`
                  : gt`${{ share: formatPercent(segment.ms / activeTotal, 0) }} active`}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function TimingLegendInline({
  breakdown,
  totalMs,
}: {
  readonly breakdown: ThreadTimingBreakdown;
  readonly totalMs: number;
}) {
  const m = useMessages();
  const segments = threadTimingSegments(breakdown, totalMs);
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-1.5 sm:grid-cols-3">
      {segments.map((segment) => (
        <span
          key={segment.group}
          className="flex min-w-0 items-center justify-between gap-2 text-xs"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              aria-hidden
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: GROUP_FILL[segment.group] }}
            />
            <span className="truncate text-muted-foreground">{m(GROUP_LABELS[segment.group])}</span>
          </span>
          <span className="shrink-0 text-foreground tabular-nums">
            {formatDuration(segment.ms, m)}
          </span>
        </span>
      ))}
    </div>
  );
}

export function ThreadReportHeader({ summary }: { readonly summary: ThreadTimingSummary }) {
  const gt = useGT();
  const title = summary.title.trim() ? summary.title : gt`Untitled thread`;
  const subtitle = [summary.provider, summary.model].filter(Boolean).join(" / ");
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 dir="auto" className="min-w-0 text-base font-bold break-words text-foreground">
          {title}
        </h2>
        {summary.active ? (
          <span className="inline-flex items-center gap-1.5 text-2xs font-semibold text-muted-foreground">
            <span
              aria-hidden
              className="size-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: PROGRESS_DOT }}
            />
            <T>In progress</T>
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
        {subtitle ? <span className="truncate">{subtitle}</span> : null}
        <span className="font-mono" dir="ltr">
          {summary.threadId}
        </span>
      </div>
    </div>
  );
}

export function ActiveHeadline({
  activeMs,
  wallTotalMs,
  idleMs,
  runCount,
}: {
  readonly activeMs: number;
  readonly wallTotalMs: number;
  readonly idleMs: number;
  readonly runCount: number;
}) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-2xl leading-tight font-bold text-foreground tabular-nums">
          {formatDuration(activeMs, m)}
        </span>
        <span className="text-xs text-muted-foreground">
          {gt`active of ${{ wall: formatDuration(wallTotalMs, m) }} wall`}
        </span>
      </div>
      <span className="text-2xs text-muted-foreground tabular-nums">
        {gt`${{ count: runCount }} ${plural({ count: runCount }, { one: "run", other: "runs" })} · ${{ idle: formatDuration(idleMs, m) }} idle`}
      </span>
    </div>
  );
}

function topRunGroups(
  breakdown: ThreadTimingBreakdown,
  activeMs: number,
  resolve: ReturnType<typeof useMessages>,
): string {
  if (activeMs <= 0) return "-";
  const top = threadTimingSegments(breakdown, activeMs)
    .filter((segment) => segment.group !== "idle")
    .toSorted((a, b) => b.ms - a.ms)
    .slice(0, 2);
  return top
    .map(
      (segment) =>
        `${resolve(GROUP_LABELS[segment.group])} ${formatPercent(segment.ms / activeMs, 0)}`,
    )
    .join(" · ");
}

function ChronologicalRunBar({
  run,
  timeline,
}: {
  readonly run: ThreadTimingRun;
  readonly timeline: ReadonlyArray<ThreadTimingTimelineSegment>;
}) {
  const m = useMessages();
  const start = run.startedMs;
  if (start === null || run.activeMs <= 0) return null;
  const end = start + run.activeMs;
  const parts = timeline
    .filter((segment) => segment.endMs > start && segment.startMs < end)
    .map((segment) => {
      const clippedStart = Math.max(segment.startMs, start);
      const clippedEnd = Math.min(segment.endMs, end);
      return {
        ...segment,
        left: ((clippedStart - start) / run.activeMs) * 100,
        width: ((clippedEnd - clippedStart) / run.activeMs) * 100,
      };
    });
  if (parts.length === 0) {
    return <TimingBar breakdown={run.breakdown} totalMs={run.activeMs} height="xs" />;
  }
  const summary = topRunGroups(run.breakdown, run.activeMs, m);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            role="img"
            aria-label={summary}
            className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted/70"
          />
        }
      >
        {parts.map((part) => (
          <span
            key={`${part.startMs}:${part.endMs}:${part.category}`}
            className="absolute inset-y-0"
            style={{
              left: `${part.left}%`,
              width: `${part.width}%`,
              backgroundColor: GROUP_FILL[threadTimingGroupOf(part.category)],
            }}
          />
        ))}
      </TooltipTrigger>
      <TooltipPopup side="top">
        <span className="tabular-nums">{summary}</span>
      </TooltipPopup>
    </Tooltip>
  );
}

export function RunsTable({
  runs,
  timeline,
  limit = 8,
  defaultExpanded = false,
  chronological = false,
}: {
  readonly runs: ReadonlyArray<ThreadTimingRun>;
  readonly timeline?: ReadonlyArray<ThreadTimingTimelineSegment> | undefined;
  readonly limit?: number;
  readonly defaultExpanded?: boolean;
  readonly chronological?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const [expanded, setExpanded] = useState(defaultExpanded);
  if (runs.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        <T>No runs recorded.</T>
      </p>
    );
  }
  const visible = expanded ? runs : runs.slice(0, limit);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-2xs font-semibold text-muted-foreground">
          <T>Runs</T>
        </h3>
        <span className="text-2xs text-muted-foreground tabular-nums">
          {gt`${{ count: runs.length }} ${plural({ count: runs.length }, { one: "run", other: "runs" })}`}
        </span>
      </div>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-border/70 text-left text-2xs text-muted-foreground">
            <th className="w-12 py-1.5 pr-3 font-semibold">
              <T>Run</T>
            </th>
            <th className="py-1.5 pr-3 font-semibold">
              <T>Status</T>
            </th>
            <th className="py-1.5 pr-3 text-right font-semibold">
              <T>Active</T>
            </th>
            <th className="min-w-44 py-1.5 font-semibold">
              <T>Where time went</T>
            </th>
          </tr>
        </thead>
        <tbody>
          {visible.map((run) => (
            <tr key={run.ordinal} className="border-b border-border/50 align-top last:border-0">
              <td className="py-2 pr-3 text-muted-foreground tabular-nums">#{run.ordinal}</td>
              <td className="py-2 pr-3 whitespace-nowrap">
                <StatusText status={run.status} />
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">
                <span>{formatDuration(run.activeMs, m)}</span>
                {run.queueMs >= 1000 ? (
                  <span className="block text-2xs text-muted-foreground">
                    {gt`+${{ queue: formatDuration(run.queueMs, m) }} queued`}
                  </span>
                ) : null}
              </td>
              <td className="min-w-44 py-2">
                {run.activeMs > 0 ? (
                  <div className="flex flex-col gap-1">
                    {chronological && timeline !== undefined ? (
                      <ChronologicalRunBar run={run} timeline={timeline} />
                    ) : (
                      <TimingBar breakdown={run.breakdown} totalMs={run.activeMs} height="xs" />
                    )}
                    <span className="text-2xs text-muted-foreground">
                      {topRunGroups(run.breakdown, run.activeMs, m)}
                    </span>
                  </div>
                ) : (
                  <span className="text-muted-foreground">-</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {runs.length > limit ? (
        <div>
          <Button size="xs" variant="ghost" onClick={() => setExpanded((value) => !value)}>
            {expanded ? <T>Show fewer runs</T> : gt`Show all ${{ count: runs.length }} runs`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function SlowestItemsList({
  items,
  limit,
}: {
  readonly items: ReadonlyArray<ThreadTimingSlowItem>;
  readonly limit?: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const shown = limit === undefined ? items : items.slice(0, limit);
  if (shown.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        <T>No item lasted a second or more.</T>
      </p>
    );
  }
  return (
    <ul className="flex flex-col">
      {shown.map((item) => {
        const content = item.label.trim();
        const monospace =
          item.type === "command_execution" ||
          item.type === "file_change" ||
          item.type === "file_search" ||
          item.type === "dynamic_tool";
        return (
          <li
            key={item.id}
            className="flex items-start justify-between gap-3 border-b border-border/50 py-2 last:border-0"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-2xs text-muted-foreground">
                {resolveLabel(ITEM_TYPE_LABELS, item.type, m)}
                {item.runOrdinal === null ? null : <> · {gt`Run #${{ run: item.runOrdinal }}`}</>}
                {item.status === "completed" ? null : (
                  <> · {resolveLabel(STATUS_LABELS, item.status, m)}</>
                )}
              </span>
              {content ? (
                <span
                  dir={monospace ? "ltr" : "auto"}
                  className={cn("truncate text-xs text-foreground", monospace && "font-mono")}
                >
                  {content}
                </span>
              ) : null}
            </div>
            <span className="shrink-0 text-xs font-medium whitespace-nowrap tabular-nums">
              {formatDuration(item.ms, m)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function TopToolsList({
  tools,
  limit,
}: {
  readonly tools: ThreadTimingDetail["resourceByTool"];
  readonly limit?: number;
}) {
  const m = useMessages();
  const shown = limit === undefined ? tools : tools.slice(0, limit);
  if (shown.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        <T>No tool execution recorded.</T>
      </p>
    );
  }
  return (
    <ul className="flex flex-col">
      {shown.map((tool) => {
        const label = TOOL_TYPE_LABELS[tool.key];
        return (
          <li
            key={tool.key}
            className="flex items-center justify-between gap-3 border-b border-border/50 py-2 last:border-0"
          >
            <span
              dir={label === undefined ? "ltr" : undefined}
              className={cn(
                "min-w-0 text-xs",
                label === undefined ? "font-mono break-all" : "truncate",
              )}
            >
              {label === undefined ? tool.key : m(label)}
            </span>
            <span className="flex shrink-0 items-baseline gap-2 whitespace-nowrap tabular-nums">
              <span className="text-2xs text-muted-foreground">{tool.count}×</span>
              <span className="text-xs font-medium">{formatDuration(tool.ms, m)}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function WaitsList({
  waits,
  limit,
}: {
  readonly waits: ThreadTimingDetail["waits"];
  readonly limit?: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const shown = limit === undefined ? waits : waits.slice(0, limit);
  if (shown.length === 0) return null;
  return (
    <ul className="flex flex-col">
      {shown.map((wait) => (
        <li
          key={wait.id}
          className="flex items-center justify-between gap-3 border-b border-border/50 py-2 last:border-0"
        >
          <span className="min-w-0 truncate text-xs">
            {resolveLabel(WAIT_KIND_LABELS, wait.kind, m)}
          </span>
          <span className="flex shrink-0 items-center gap-3 whitespace-nowrap">
            <StatusText status={wait.status} />
            <span className="text-xs font-medium tabular-nums">{formatDuration(wait.ms, m)}</span>
          </span>
        </li>
      ))}
      {limit !== undefined && waits.length > limit ? (
        <li className="pt-2 text-2xs text-muted-foreground">
          {gt`Showing the ${{ shown: limit }} longest of ${{ total: waits.length }}`}
        </li>
      ) : null}
    </ul>
  );
}

export function SubagentsList({
  subagents,
  limit,
}: {
  readonly subagents: ThreadTimingDetail["subagents"];
  readonly limit?: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const shown = limit === undefined ? subagents : subagents.slice(0, limit);
  if (shown.length === 0) return null;
  return (
    <ul className="flex flex-col">
      {shown.map((subagent) => (
        <li
          key={subagent.id}
          className="flex items-center justify-between gap-3 border-b border-border/50 py-2 last:border-0"
        >
          <span dir="auto" className="min-w-0 truncate text-xs">
            {subagent.title.trim() ? subagent.title : gt`Subagent`}
          </span>
          <span className="flex shrink-0 items-center gap-3 whitespace-nowrap">
            <StatusText status={subagent.status} />
            <span className="text-xs font-medium tabular-nums">
              {formatDuration(subagent.ms, m)}
            </span>
          </span>
        </li>
      ))}
      {limit !== undefined && subagents.length > limit ? (
        <li className="pt-2 text-2xs text-muted-foreground">
          {gt`Showing the ${{ shown: limit }} longest of ${{ total: subagents.length }}`}
        </li>
      ) : null}
    </ul>
  );
}

export function MethodologyNote() {
  return (
    <details className="border-t border-border/60 pt-4 text-2xs text-muted-foreground">
      <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
        <T>How time is counted</T>
      </summary>
      <div className="mt-2 flex max-w-prose flex-col gap-1.5">
        <p>
          <T>
            Wall-clock time is split into mutually exclusive segments; overlapping tools and
            subagents count once. Resource lists add each item's own duration.
          </T>
        </p>
        <p>
          <T>
            Model inference includes streamed output and uncovered gaps inside a provider turn,
            including first-token latency.
          </T>
        </p>
        <p>
          <T>
            The window runs from first to last activity; days spent only waiting for auto-settlement
            are excluded. Calls like t3_thread_wait count as waiting, not tool execution.
          </T>
        </p>
      </div>
    </details>
  );
}
