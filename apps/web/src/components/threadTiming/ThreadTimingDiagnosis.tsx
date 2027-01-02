import type { ThreadTimingDetail } from "@t3tools/contracts/threadTiming";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import {
  THREAD_TIMING_GROUP_CATEGORIES,
  threadTimingSegments,
  type ThreadTimingGroup,
} from "@t3tools/shared/threadTiming";
import { formatPercent } from "@t3tools/shared/usageFormat";
import { T, plural, useGT, useMessages } from "gt-react";

import {
  CATEGORY_LABELS,
  GROUP_DESCRIPTIONS,
  GROUP_LABELS,
  resolveLabel,
  TOOL_TYPE_LABELS,
} from "./threadTimingCopy";
import {
  ActiveHeadline,
  MethodologyNote,
  RunsTable,
  SlowestItemsList,
  SubagentsList,
  ThreadReportHeader,
  TimingBar,
  TimingLegendInline,
  TopToolsList,
  WaitsList,
} from "./ThreadTimingPrimitives";

function GroupContext({
  group,
  detail,
}: {
  readonly group: ThreadTimingGroup;
  readonly detail: ThreadTimingDetail;
}) {
  const gt = useGT();
  const m = useMessages();
  const breakdown = detail.summary.breakdown;
  if (group === "tool") {
    const count = detail.resourceByTool.reduce((sum, tool) => sum + tool.count, 0);
    const top = detail.resourceByTool[0];
    if (count === 0) return null;
    return (
      <>
        {gt`${{ count }} ${plural({ count }, { one: "tool call", other: "tool calls" })}`}
        {top === undefined
          ? null
          : ` · ${resolveLabel(TOOL_TYPE_LABELS, top.key, m)} ${formatDuration(top.ms, m)}`}
      </>
    );
  }
  if (group === "waitingUser") return <>{m(GROUP_DESCRIPTIONS.waitingUser)}</>;
  if (group === "waitingAgents") {
    const categories = THREAD_TIMING_GROUP_CATEGORIES.waitingAgents.filter(
      (category) => breakdown[category] > 0,
    );
    if (categories.length <= 1) return <>{m(GROUP_DESCRIPTIONS.waitingAgents)}</>;
    return (
      <>
        {categories
          .map(
            (category) =>
              `${m(CATEGORY_LABELS[category])} ${formatDuration(breakdown[category], m)}`,
          )
          .join(" · ")}
      </>
    );
  }
  const categories = THREAD_TIMING_GROUP_CATEGORIES[group].filter(
    (category) => breakdown[category] > 0,
  );
  if (categories.length <= 1) return <>{m(GROUP_DESCRIPTIONS[group])}</>;
  return (
    <>
      {categories
        .map(
          (category) => `${m(CATEGORY_LABELS[category])} ${formatDuration(breakdown[category], m)}`,
        )
        .join(" · ")}
    </>
  );
}

export function DiagnosisFindings({
  detail,
  limit = 3,
}: {
  readonly detail: ThreadTimingDetail;
  readonly limit?: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const summary = detail.summary;
  const active = Math.max(summary.activeMs, 1);
  const groups = threadTimingSegments(summary.breakdown, summary.wallTotalMs)
    .filter((segment) => segment.group !== "idle")
    .toSorted((a, b) => b.ms - a.ms)
    .slice(0, limit);
  if (groups.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        <T>No active time recorded yet.</T>
      </p>
    );
  }
  return (
    <ol className="flex flex-col">
      {groups.map((group, index) => (
        <li
          key={group.group}
          className="grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-border/50 py-2.5 last:border-0"
        >
          <span className="font-mono text-2xs text-muted-foreground">
            {String(index + 1).padStart(2, "0")}
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm text-foreground">
              {gt`${{ label: m(GROUP_LABELS[group.group]) }} ${{ share: formatPercent(group.ms / active, 0) }} of active time`}
            </span>
            <span className="min-w-0 text-2xs text-muted-foreground">
              <GroupContext group={group.group} detail={detail} />
            </span>
          </div>
          <span className="text-sm font-medium whitespace-nowrap tabular-nums">
            {formatDuration(group.ms, m)}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ThreadTimingDiagnosis({ detail }: { readonly detail: ThreadTimingDetail }) {
  const summary = detail.summary;
  return (
    <div className="flex flex-col gap-8">
      <ThreadReportHeader summary={summary} />

      <section className="flex flex-col gap-4">
        <ActiveHeadline
          activeMs={summary.activeMs}
          wallTotalMs={summary.wallTotalMs}
          idleMs={summary.idleMs}
          runCount={summary.runCount}
        />
        <TimingBar breakdown={summary.breakdown} totalMs={summary.wallTotalMs} height="md" />
        <div className="flex flex-col gap-1">
          <h3 className="text-2xs font-semibold text-muted-foreground">
            <T>Diagnosis</T>
          </h3>
          <DiagnosisFindings detail={detail} limit={3} />
        </div>
        <TimingLegendInline breakdown={summary.breakdown} totalMs={summary.wallTotalMs} />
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

      <section className="border-t border-border/60 pt-6">
        <RunsTable runs={detail.runs} limit={6} />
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
