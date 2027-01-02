import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";

import { useThreadTimingDetail } from "../../state/threadTiming";
import { Button } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { DiagnosisFindings } from "./ThreadTimingDiagnosis";
import {
  ActiveHeadline,
  MethodologyNote,
  SlowestItemsList,
  ThreadReportHeader,
  TimingBar,
  TimingLegendInline,
  TopToolsList,
} from "./ThreadTimingPrimitives";
import { DEFAULT_TIMING_DAYS, timingSearchFor } from "./threadTiming.logic";

function PanelMessage({
  text,
  onRetry,
}: {
  readonly text: string;
  readonly onRetry?: (() => void) | undefined;
}) {
  const gt = useGT();
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-3 px-6 py-10 text-center text-xs text-muted-foreground">
      <p>{text}</p>
      {onRetry === undefined ? null : (
        <Button size="xs" variant="outline" onClick={onRetry}>
          {gt`Try again`}
        </Button>
      )}
    </div>
  );
}

export function ThreadTimingPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const query = useThreadTimingDetail(threadRef.environmentId, {
    threadId: threadRef.threadId,
  });
  const detail = query.data ?? null;
  const refreshLabel = query.isPending ? gt`Refreshing…` : gt`Refresh`;

  return (
    <div className="flex h-full min-h-0 flex-col" aria-busy={query.isPending}>
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
        <span className="min-w-0 truncate font-medium text-foreground">
          <T>Thread time</T>
        </span>
        <SharedTooltipTrigger
          label={refreshLabel}
          render={
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={refreshLabel}
              disabled={query.isPending}
              onClick={query.refresh}
            />
          }
        >
          <RefreshIcon size="xs" refreshing={query.isPending} />
        </SharedTooltipTrigger>
      </header>

      {query.error !== null && detail === null ? (
        <PanelMessage text={query.error} onRetry={query.refresh} />
      ) : detail === null ? (
        query.isPending ? (
          <PanelMessage text={gt`Loading thread time…`} />
        ) : (
          <PanelMessage
            text={gt`No timing data recorded for this thread yet.`}
            onRetry={query.refresh}
          />
        )
      ) : (
        <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pt-4 pb-8">
            <ThreadReportHeader summary={detail.summary} />

            <section className="flex flex-col gap-3">
              <ActiveHeadline
                activeMs={detail.summary.activeMs}
                wallTotalMs={detail.summary.wallTotalMs}
                idleMs={detail.summary.idleMs}
                runCount={detail.summary.runCount}
              />
              <TimingBar
                breakdown={detail.summary.breakdown}
                totalMs={detail.summary.wallTotalMs}
                height="md"
              />
              <DiagnosisFindings detail={detail} limit={3} />
              <TimingLegendInline
                breakdown={detail.summary.breakdown}
                totalMs={detail.summary.wallTotalMs}
              />
            </section>

            {detail.slowestItems.length > 0 || detail.resourceByTool.length > 0 ? (
              <section className="flex flex-col gap-1 border-t border-border/60 pt-5">
                <h3 className="text-2xs font-semibold text-muted-foreground">
                  <T>Slowest items</T>
                </h3>
                <SlowestItemsList items={detail.slowestItems} limit={4} />
                <h3 className="mt-3 text-2xs font-semibold text-muted-foreground">
                  <T>Top tools by time</T>
                </h3>
                <TopToolsList tools={detail.resourceByTool} limit={4} />
              </section>
            ) : null}

            <div className="flex flex-col gap-4 border-t border-border/60 pt-5">
              <Button
                variant="outline"
                size="sm"
                className="self-start"
                render={
                  <Link
                    to="/timings"
                    search={timingSearchFor({
                      env: threadRef.environmentId,
                      thread: threadRef.threadId,
                      days: DEFAULT_TIMING_DAYS,
                      view: "diagnosis",
                    })}
                  />
                }
              >
                <T>Open full report</T>
              </Button>
              <MethodologyNote />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
