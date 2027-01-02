import { ThreadId, type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ThreadTimingSummary } from "@t3tools/contracts/threadTiming";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { T, plural, useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { isElectron } from "~/env";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { useThreadTimingDetail, useThreadTimingOverview } from "../../state/threadTiming";
import { Button } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset, useSidebarMobile } from "../ui/sidebar";
import { Skeleton } from "../ui/skeleton";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { ThreadTimingDiagnosis } from "./ThreadTimingDiagnosis";
import { ThreadTimingLedger } from "./ThreadTimingLedger";
import { PROGRESS_DOT } from "./threadTimingPalette";
import { TimingBar } from "./ThreadTimingPrimitives";
import { ThreadTimingTimeline } from "./ThreadTimingTimeline";
import { VIEW_LABELS } from "./threadTimingCopy";
import {
  DEFAULT_TIMING_VIEW,
  TIMING_DAY_OPTIONS,
  TIMING_VIEWS,
  selectTimingEnvironment,
  timingSearchFor,
  type ThreadTimingDays,
  type ThreadTimingView,
} from "./threadTiming.logic";

function RailSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-4 py-2">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="flex flex-col gap-2">
          <Skeleton className="h-3.5 w-3/4" />
          <Skeleton className="h-1 w-full" shape="pill" />
          <Skeleton className="h-2.5 w-1/2" />
        </div>
      ))}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-3 w-1/3" />
      </div>
      <div className="flex flex-col gap-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-2.5 w-full" shape="pill" />
        <Skeleton className="h-28 w-full" />
      </div>
      <div className="flex flex-col gap-2 border-t border-border/60 pt-6">
        <Skeleton className="h-3 w-16" />
        {[0, 1, 2, 3, 4].map((row) => (
          <Skeleton key={row} className="h-5 w-full" />
        ))}
      </div>
    </div>
  );
}

function ThreadRailRow({
  thread,
  selected,
  environmentId,
  days,
  view,
}: {
  readonly thread: ThreadTimingSummary;
  readonly selected: boolean;
  readonly environmentId: EnvironmentId | null;
  readonly days: ThreadTimingDays;
  readonly view: ThreadTimingView;
}) {
  const gt = useGT();
  const m = useMessages();
  const title = thread.title.trim() ? thread.title : gt`Untitled thread`;
  return (
    <li>
      <Link
        to="/timings"
        search={timingSearchFor({
          env: environmentId ?? undefined,
          thread: thread.threadId,
          days,
          view,
        })}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex flex-col gap-1.5 rounded-md px-2.5 py-2 outline-none transition-colors hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          selected && "bg-accent hover:bg-accent",
        )}
      >
        <span className="flex min-w-0 items-start justify-between gap-2">
          <span dir="auto" className="min-w-0 truncate text-sm font-medium text-foreground">
            {title}
          </span>
          {thread.active ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-2xs text-muted-foreground">
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: PROGRESS_DOT }}
              />
              <T>In progress</T>
            </span>
          ) : null}
        </span>
        <TimingBar breakdown={thread.breakdown} totalMs={thread.wallTotalMs} height="xs" />
        <span className="flex items-center justify-between gap-2 text-2xs tabular-nums">
          <span className="font-medium text-foreground">{formatDuration(thread.activeMs, m)}</span>
          <span className="text-muted-foreground">
            {gt`${{ count: thread.runCount }} ${plural({ count: thread.runCount }, { one: "run", other: "runs" })}`}
          </span>
        </span>
      </Link>
    </li>
  );
}

function messageBlock(children: ReactNode) {
  return (
    <div className="flex flex-col items-start gap-3 py-10 text-sm text-muted-foreground">
      {children}
    </div>
  );
}

export function ThreadTimingPage() {
  const search = useSearch({ from: "/_chat/timings" });
  const navigate = useNavigate();
  const gt = useGT();
  const m = useMessages();
  const { isReady, environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { setOpenMobile, isMobile } = useSidebarMobile();

  const connected = environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const connectedIds = connected.map((environment) => environment.environmentId);
  const environmentId = selectTimingEnvironment(connectedIds, search.env, primaryEnvironmentId);
  const view = search.view ?? DEFAULT_TIMING_VIEW;

  const overviewQuery = useThreadTimingOverview(environmentId, {
    days: search.days,
    limit: 20,
  });
  const threads = overviewQuery.data?.threads ?? [];

  const explicitThreadId = search.thread === undefined ? null : ThreadId.make(search.thread);
  const selectedThreadId = explicitThreadId ?? threads[0]?.threadId ?? null;
  const detailQuery = useThreadTimingDetail(
    environmentId,
    selectedThreadId === null
      ? null
      : { threadId: selectedThreadId, includeTimeline: view === "timeline" },
  );
  const detail = detailQuery.data ?? null;

  const overviewError = overviewQuery.error;
  const detailError = selectedThreadId === null ? null : detailQuery.error;
  const refreshing = overviewQuery.isPending || detailQuery.isPending;

  const refresh = () => {
    overviewQuery.refresh();
    if (selectedThreadId !== null) detailQuery.refresh();
  };

  const changeEnvironment = (value: EnvironmentId) => {
    if (isMobile) setOpenMobile(false);
    void navigate({
      to: "/timings",
      search: timingSearchFor({ env: value, days: search.days, view: search.view }),
      replace: true,
    });
  };

  const changeDays = (values: Array<string>) => {
    const parsed = Number(values[0]);
    if (!(TIMING_DAY_OPTIONS as ReadonlyArray<number>).includes(parsed)) return;
    void navigate({
      to: "/timings",
      search: { ...search, days: parsed as ThreadTimingDays },
      replace: true,
    });
  };

  const changeView = (values: Array<string>) => {
    const next = values[0];
    if (!(TIMING_VIEWS as ReadonlyArray<string>).includes(next ?? "")) return;
    const nextView = next as ThreadTimingView;
    void navigate({
      to: "/timings",
      search: { ...search, view: nextView },
      replace: true,
    });
  };

  const selectedEnvironmentLabel =
    connected.find((environment) => environment.environmentId === environmentId)?.label ?? "";

  const detailBody = (() => {
    if (detailError !== null) {
      return (
        <div className="flex flex-col items-start gap-3 py-8 text-sm text-muted-foreground">
          <p>{detailError}</p>
          <Button size="sm" variant="outline" onClick={refresh}>
            <T>Try again</T>
          </Button>
        </div>
      );
    }
    if (detail !== null) {
      if (view === "diagnosis") return <ThreadTimingDiagnosis detail={detail} />;
      if (view === "timeline") return <ThreadTimingTimeline detail={detail} />;
      return <ThreadTimingLedger detail={detail} />;
    }
    if (selectedThreadId === null) {
      return messageBlock(
        <p>
          <T>Select a thread to see where its time went.</T>
        </p>,
      );
    }
    if (detailQuery.isPending) return <DetailSkeleton />;
    return messageBlock(
      <p>
        <T>This thread could not be found in the selected environment.</T>
      </p>,
    );
  })();

  return (
    <SidebarInset
      {...workspaceAreaProps("timings", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt`Thread time breadcrumb`} className="flex-1">
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T>Thread time</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {connected.length > 1 ? (
            <Select
              value={environmentId}
              itemToStringValue={(value) =>
                connected.find((environment) => environment.environmentId === value)?.label ?? ""
              }
              onValueChange={(value) => {
                if (value !== null) changeEnvironment(value);
              }}
            >
              <SelectTrigger
                size="sm"
                className="w-auto max-w-56"
                aria-label={gt({ context: "a T3 Code server to pick" })`Environment`}
              >
                <SelectValue>{selectedEnvironmentLabel}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {connected.map((environment) => (
                  <SelectItem key={environment.environmentId} value={environment.environmentId}>
                    {environment.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          <ToggleGroup
            aria-label={gt`Time window`}
            size="sm"
            value={[String(search.days)]}
            onValueChange={changeDays}
          >
            {TIMING_DAY_OPTIONS.map((option) => (
              <Toggle key={option} value={String(option)}>
                {gt`${{ days: option }}d`}
              </Toggle>
            ))}
          </ToggleGroup>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Refresh`}
            aria-busy={refreshing}
            disabled={environmentId === null || refreshing}
            onClick={refresh}
          >
            <RefreshIcon size="sm" refreshing={refreshing} />
          </Button>
        </WorkspacePageHeader>

        <ScrollArea className="min-h-0 flex-1" observeContent>
          {!isReady ? (
            <div className="mx-auto flex w-full max-w-6xl flex-col lg:flex-row">
              <aside className="lg:w-72 lg:shrink-0 lg:border-r lg:border-border/70">
                <RailSkeleton />
              </aside>
              <div className="min-w-0 flex-1 px-5 pt-5 pb-12 lg:px-8">
                <div className="mx-auto w-full max-w-3xl">
                  <DetailSkeleton />
                </div>
              </div>
            </div>
          ) : environmentId === null ? (
            <div className="mx-auto w-full max-w-6xl px-5 pt-6">
              {messageBlock(
                <p>
                  <T>Connect an environment to see where thread time went.</T>
                </p>,
              )}
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-6xl flex-col lg:flex-row">
              <aside className="flex min-w-0 flex-col border-b border-border/70 lg:w-72 lg:shrink-0 lg:border-r lg:border-b-0">
                <div className="flex items-baseline justify-between gap-2 px-4 pt-4 pb-2">
                  <h2 className="text-xs font-semibold text-muted-foreground">
                    <T>Threads</T>
                  </h2>
                  <span className="text-2xs text-muted-foreground">
                    {gt`Last ${{ days: search.days }} days`}
                  </span>
                </div>
                {overviewQuery.isPending && threads.length === 0 ? (
                  <RailSkeleton />
                ) : threads.length === 0 ? (
                  <p className="px-4 pt-2 pb-5 text-xs text-muted-foreground">
                    <T>No thread activity in this window.</T>
                  </p>
                ) : (
                  <ul className="flex max-h-64 flex-col gap-0.5 overflow-y-auto px-2 pb-3 lg:max-h-none lg:overflow-visible">
                    {threads.map((thread) => (
                      <ThreadRailRow
                        key={thread.threadId}
                        thread={thread}
                        selected={thread.threadId === selectedThreadId}
                        environmentId={environmentId}
                        days={search.days}
                        view={view}
                      />
                    ))}
                  </ul>
                )}
              </aside>

              <main className="min-w-0 flex-1 px-5 pt-5 pb-12 lg:px-8">
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
                  {overviewError === null ? null : (
                    <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-3 text-xs text-error-foreground">
                      <span className="min-w-0">{overviewError}</span>
                      <Button size="xs" variant="outline" onClick={refresh}>
                        <T>Try again</T>
                      </Button>
                    </div>
                  )}
                  <div className="flex justify-end">
                    <ToggleGroup
                      aria-label={gt`Report view`}
                      size="sm"
                      value={[view]}
                      onValueChange={changeView}
                    >
                      {TIMING_VIEWS.map((option) => (
                        <Toggle key={option} value={option}>
                          {m(VIEW_LABELS[option])}
                        </Toggle>
                      ))}
                    </ToggleGroup>
                  </div>
                  {detailBody}
                </div>
              </main>
            </div>
          )}
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
