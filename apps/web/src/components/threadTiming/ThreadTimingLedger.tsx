import type { ThreadTimingDetail } from "@t3tools/contracts/threadTiming";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { threadTimingSegments } from "@t3tools/shared/threadTiming";
import { formatPercent } from "@t3tools/shared/usageFormat";
import { T, useGT, useMessages } from "gt-react";

import { GROUP_LABELS } from "./threadTimingCopy";
import {
  ActiveHeadline,
  MethodologyNote,
  RunsTable,
  SlowestItemsList,
  SubagentsList,
  ThreadReportHeader,
  TimingBar,
  TimingLegend,
  TopToolsList,
  WaitsList,
} from "./ThreadTimingPrimitives";

export function ThreadTimingLedger({ detail }: { readonly detail: ThreadTimingDetail }) {
  const gt = useGT();
  const m = useMessages();
  const summary = detail.summary;
  const top = threadTimingSegments(summary.breakdown, Math.max(summary.activeMs, 1))
    .filter((segment) => segment.group !== "idle")
    .toSorted((a, b) => b.ms - a.ms)[0];
  const active = Math.max(summary.activeMs, 1);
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
        <TimingBar breakdown={summary.breakdown} totalMs={summary.wallTotalMs} height="md" />
        {top === undefined ? null : (
          <p className="max-w-prose text-sm text-muted-foreground">
            {gt`${{ label: m(GROUP_LABELS[top.group]) }} accounts for ${{ share: formatPercent(top.ms / active, 0) }} of active time.`}
          </p>
        )}
        <TimingLegend
          breakdown={summary.breakdown}
          wallTotalMs={summary.wallTotalMs}
          activeMs={summary.activeMs}
        />
      </section>

      <section className="border-t border-border/60 pt-6">
        <RunsTable runs={detail.runs} limit={8} />
      </section>

      <section className="grid gap-x-10 gap-y-8 border-t border-border/60 pt-6 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-2xs font-semibold text-muted-foreground">
            <T>Slowest items</T>
          </h3>
          <SlowestItemsList items={detail.slowestItems} limit={6} />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-2xs font-semibold text-muted-foreground">
            <T>Top tools by time</T>
          </h3>
          <TopToolsList tools={detail.resourceByTool} limit={6} />
        </div>
      </section>

      {detail.waitCount > 0 || detail.subagentCount > 0 ? (
        <section className="grid gap-x-10 gap-y-8 border-t border-border/60 pt-6 md:grid-cols-2">
          {detail.waitCount > 0 ? (
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-2xs font-semibold text-muted-foreground">
                  <T>Waiting for you</T>
                </h3>
                <span className="text-2xs text-muted-foreground tabular-nums">
                  {gt`${{ count: detail.waitCount }} · ${{ total: formatDuration(detail.waitTotalMs, m) }}`}
                </span>
              </div>
              <WaitsList waits={detail.waits} limit={6} />
            </div>
          ) : null}
          {detail.subagentCount > 0 ? (
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-2xs font-semibold text-muted-foreground">
                  <T>Subagents</T>
                </h3>
                <span className="text-2xs text-muted-foreground tabular-nums">
                  {gt`${{ count: detail.subagentCount }} · ${{ total: formatDuration(detail.subagentTotalMs, m) }}`}
                </span>
              </div>
              <SubagentsList subagents={detail.subagents} limit={6} />
            </div>
          ) : null}
        </section>
      ) : null}

      <MethodologyNote />
    </div>
  );
}
