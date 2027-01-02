import type {
  ThreadTimingDetail,
  ThreadTimingTimelineSegment,
} from "@t3tools/contracts/threadTiming";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { threadTimingGroupOf } from "@t3tools/shared/threadTiming";
import { formatPercent } from "@t3tools/shared/usageFormat";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { GROUP_FILL } from "./threadTimingPalette";
import {
  ActiveHeadline,
  MethodologyNote,
  RunsTable,
  SlowestItemsList,
  SubagentsList,
  ThreadReportHeader,
  TimingLegendInline,
  TopToolsList,
  WaitsList,
} from "./ThreadTimingPrimitives";

const momentFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatMoment(ms: number): string {
  return momentFormatter.format(ms);
}

function OverviewStrip({
  segments,
  windowStartMs,
  windowEndMs,
  mode,
}: {
  readonly segments: ReadonlyArray<ThreadTimingTimelineSegment>;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly mode: "wall" | "active";
}) {
  const gt = useGT();
  const m = useMessages();
  if (segments.length === 0) {
    return <div className="h-3 w-full rounded-full bg-muted" />;
  }
  const wallSpan = Math.max(windowEndMs - windowStartMs, 1);
  const activeTotal = Math.max(
    segments.reduce((sum, segment) => sum + (segment.endMs - segment.startMs), 0),
    1,
  );
  const positioned = segments.reduce<{
    readonly items: ReadonlyArray<
      ThreadTimingTimelineSegment & { readonly left: number; readonly width: number }
    >;
    readonly offset: number;
  }>(
    (acc, segment) => {
      const duration = segment.endMs - segment.startMs;
      const left =
        mode === "wall"
          ? ((segment.startMs - windowStartMs) / wallSpan) * 100
          : (acc.offset / activeTotal) * 100;
      const width = mode === "wall" ? (duration / wallSpan) * 100 : (duration / activeTotal) * 100;
      return {
        items: [
          ...acc.items,
          {
            ...segment,
            left: Math.max(0, Math.min(100, left)),
            width: Math.max(0, width),
          },
        ],
        offset: mode === "active" ? acc.offset + duration : acc.offset,
      };
    },
    { items: [], offset: 0 },
  ).items;
  const activeShare =
    (segments.reduce((sum, segment) => sum + (segment.endMs - segment.startMs), 0) || 0) / wallSpan;
  const summary =
    mode === "wall"
      ? gt`Active ${{ active: formatPercent(activeShare, 0) }} of wall clock`
      : gt`${{ active: formatDuration(activeTotal, m) }} of active time`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            role="img"
            aria-label={summary}
            className="relative h-3 w-full overflow-hidden rounded-full bg-muted/60"
          />
        }
      >
        {positioned.map((part) => (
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

export function ThreadTimingTimeline({ detail }: { readonly detail: ThreadTimingDetail }) {
  const gt = useGT();
  const summary = detail.summary;
  const timeline = detail.timeline;
  const [mode, setMode] = useState<"wall" | "active">("wall");
  return (
    <div className="flex flex-col gap-8">
      <ThreadReportHeader summary={summary} />

      <section className="flex flex-col gap-3">
        <ActiveHeadline
          activeMs={summary.activeMs}
          wallTotalMs={summary.wallTotalMs}
          idleMs={summary.idleMs}
          runCount={summary.runCount}
        />
        {timeline === undefined ? (
          <p className="text-xs text-muted-foreground">
            <T>Timeline data is not available for this thread yet.</T>
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-2xs font-semibold text-muted-foreground">
                <T>Timeline</T>
              </h3>
              <ToggleGroup
                aria-label={gt`Timeline scope`}
                size="sm"
                value={[mode]}
                onValueChange={(values) => {
                  const next = values[0];
                  if (next === "wall" || next === "active") setMode(next);
                }}
              >
                <Toggle value="wall">
                  <T>Wall clock</T>
                </Toggle>
                <Toggle value="active">
                  <T>Active only</T>
                </Toggle>
              </ToggleGroup>
            </div>
            <OverviewStrip
              segments={timeline}
              windowStartMs={summary.windowStartMs}
              windowEndMs={summary.windowEndMs}
              mode={mode}
            />
            <div className="flex items-center justify-between gap-3 text-2xs text-muted-foreground tabular-nums">
              <span>{formatMoment(summary.windowStartMs)}</span>
              <span>{mode === "active" ? <T>Idle gaps removed</T> : null}</span>
              <span>{formatMoment(summary.windowEndMs)}</span>
            </div>
            <TimingLegendInline breakdown={summary.breakdown} totalMs={summary.wallTotalMs} />
          </>
        )}
      </section>

      <section className="border-t border-border/60 pt-6">
        <RunsTable
          runs={detail.runs}
          timeline={timeline}
          limit={8}
          chronological={timeline !== undefined}
        />
      </section>

      <section className="grid gap-x-10 gap-y-8 border-t border-border/60 pt-6 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-2xs font-semibold text-muted-foreground">
            <T>Slowest items</T>
          </h3>
          <SlowestItemsList items={detail.slowestItems} limit={5} />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-2xs font-semibold text-muted-foreground">
            <T>Top tools by time</T>
          </h3>
          <TopToolsList tools={detail.resourceByTool} limit={5} />
        </div>
      </section>

      {detail.waitCount > 0 || detail.subagentCount > 0 ? (
        <section className="grid gap-x-10 gap-y-8 border-t border-border/60 pt-6 md:grid-cols-2">
          {detail.waitCount > 0 ? (
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="text-2xs font-semibold text-muted-foreground">
                <T>Waiting for you</T>
              </h3>
              <WaitsList waits={detail.waits} limit={5} />
            </div>
          ) : null}
          {detail.subagentCount > 0 ? (
            <div className="flex min-w-0 flex-col gap-1">
              <h3 className="text-2xs font-semibold text-muted-foreground">
                <T>Subagents</T>
              </h3>
              <SubagentsList subagents={detail.subagents} limit={5} />
            </div>
          ) : null}
        </section>
      ) : null}

      <MethodologyNote />
    </div>
  );
}
