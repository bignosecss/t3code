import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { VcsGraphCommit } from "@t3tools/contracts/git";
import type { ReviewDiffFileStat } from "@t3tools/contracts/review";
import {
  commitGraphStatusRevision,
  revisionedQuery,
} from "@t3tools/client-runtime/state/revisionedQuery";
import { msg, T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon, CopyIcon, FileDiffIcon } from "lucide-react";
import { useState } from "react";

import { useDiffPanelStore } from "~/diffPanelStore";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { cn } from "~/lib/utils";
import { commitCopyTarget, copyActiveReference } from "~/lib/copyThreadReference";
import { useRightPanelStore } from "~/rightPanelStore";
import { useProject, useQuietThreadShell, useServerConfigs } from "~/state/entities";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { vcsEnvironment } from "~/state/vcs";
import { DiffStatLabel } from "../chat/DiffStatLabel";
import { Button, InlineButton } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  GIT_GRAPH_LANE_WIDTH,
  GIT_GRAPH_MID_Y as MID_Y,
  GIT_GRAPH_ROW_HEIGHT as ROW_H,
  gitGraphIncomingLanePath,
  gitGraphLanePath,
  gitGraphLaneX as laneX,
} from "./gitGraphGeometry";
import { layoutGitGraph } from "./gitGraphLayout";

const LANE_COLORS = [
  "var(--git-graph-lane-1, light-dark(#2a78d6, #3987e5))",
  "var(--git-graph-lane-2, light-dark(#eb6834, #d95926))",
  "var(--git-graph-lane-3, light-dark(#0aa672, #199e70))",
  "var(--git-graph-lane-4, light-dark(#9c6903, #c98500))",
  "var(--git-graph-lane-5, light-dark(#da6f98, #d55181))",
  "var(--git-graph-lane-6, light-dark(#6250d6, #9085e9))",
] as const;

const laneColor = (lane: number) => LANE_COLORS[lane % LANE_COLORS.length]!;

const FILE_CHANGE_KINDS = {
  new: { letter: "A", label: msg("Added"), className: "text-diff-addition-foreground" },
  change: { letter: "M", label: msg("Modified"), className: "text-muted-foreground" },
  deleted: { letter: "D", label: msg("Deleted"), className: "text-diff-deletion-foreground" },
  "rename-pure": { letter: "R", label: msg("Renamed"), className: "text-muted-foreground" },
  "rename-changed": { letter: "R", label: msg("Renamed"), className: "text-muted-foreground" },
} as const;

function GitGraphMessage(props: { title: string; onRetry?: (() => void) | undefined }) {
  return (
    <div
      data-git-graph-message=""
      className="flex h-full min-h-0 flex-col items-center justify-center gap-3 p-4 text-center text-sm text-muted-foreground"
    >
      <p role="status" className="break-words">
        {props.title}
      </p>
      {props.onRetry ? (
        <Button size="sm" variant="outline" onClick={props.onRetry}>
          <T>Try again</T>
        </Button>
      ) : null}
    </div>
  );
}

function CommitFiles(props: {
  environmentId: EnvironmentId;
  cwd: string;
  sha: string;
  onOpenCommit: (sha: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const preview = useEnvironmentQuery(
    reviewEnvironment.diffPreview({
      environmentId: props.environmentId,
      input: { cwd: props.cwd, commitSha: props.sha, metadataOnly: true },
    }),
    messages,
  );
  if (preview.data === null && preview.isPending) {
    return (
      <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">
        {gt`Loading changed files...`}
      </p>
    );
  }
  if (preview.data === null && preview.error !== null) {
    return (
      <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground">
        <span role="status" className="min-w-0 flex-1 wrap-anywhere">
          {preview.error}
        </span>
        <Button size="xs" variant="outline" onClick={preview.refresh}>
          <T>Try again</T>
        </Button>
      </div>
    );
  }
  const source = preview.data?.sources.find(
    (entry) => entry.kind === "commit" && entry.headRef === props.sha,
  );
  const files = source?.files ?? [];
  if (files.length === 0) {
    return (
      <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">
        {gt`No changed files`}
      </p>
    );
  }
  return (
    <ul className="flex flex-col">
      {files.map((file: ReviewDiffFileStat) => {
        const change = FILE_CHANGE_KINDS[file.changeType ?? "change"];
        const label = messages(change.label);
        return (
          <li key={`${file.previousPath ?? ""}\u0000${file.path}`}>
            <button
              type="button"
              data-git-graph-file-row=""
              className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-left text-xs outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
              aria-label={`${label}: ${file.path}`}
              onClick={() => props.onOpenCommit(props.sha)}
            >
              <span
                aria-hidden
                className={cn("w-3 shrink-0 font-mono text-2xs font-medium", change.className)}
              >
                {change.letter}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono" dir="auto">
                {file.previousPath ? `${file.previousPath} → ${file.path}` : file.path}
              </span>
              <DiffStatLabel
                additions={file.additions}
                deletions={file.deletions}
                layout="inline"
                className="shrink-0 text-2xs"
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function GitGraphRows(props: {
  commits: ReadonlyArray<VcsGraphCommit>;
  environmentId: EnvironmentId;
  cwd: string;
  expandedSha: string | null;
  onToggleCommit: (sha: string) => void;
  onOpenCommit: (sha: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const copyLabel = messages(msg("Copy commit SHA"));
  const { rows, maxLanes } = layoutGitGraph(props.commits);
  const width = maxLanes * GIT_GRAPH_LANE_WIDTH;
  return (
    <ol className="min-h-0 flex-1 overflow-auto overscroll-contain py-1 text-xs">
      {rows.map(({ commit, lane, passing, incoming, incomingExtra, outgoing }) => {
        const shortSha = commit.sha.slice(0, 7);
        const refs = commit.refs.join(", ");
        const parents = commit.parents.map((sha) => sha.slice(0, 7)).join(", ");
        const parentLabel = parents ? gt`Parent commits: ${{ parents }}` : null;
        const expanded = props.expandedSha === commit.sha;
        return (
          <li
            key={commit.sha}
            className="group [content-visibility:auto] [contain-intrinsic-block-size:28px]"
          >
            <SharedTooltipTrigger
              render={
                <div
                  data-git-graph-row=""
                  className="flex min-h-7 items-center gap-2 px-2 focus-within:bg-accent/50 hover:bg-accent/50"
                />
              }
              label={
                <div className="max-h-48 space-y-1 overflow-auto wrap-anywhere">
                  <p>{commit.subject}</p>
                  {refs ? <p className="font-mono">{refs}</p> : null}
                  <p className="font-mono">{commit.sha}</p>
                  {parentLabel ? <p>{parentLabel}</p> : null}
                </div>
              }
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                aria-expanded={expanded}
                onClick={() => props.onToggleCommit(commit.sha)}
              >
                <ChevronRightIcon
                  aria-hidden
                  className={cn(
                    "size-3 shrink-0 text-muted-foreground transition-transform",
                    expanded && "rotate-90",
                  )}
                />
                <svg
                  width={width}
                  height={ROW_H}
                  viewBox={`0 0 ${width} ${ROW_H}`}
                  fill="none"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  shapeRendering="geometricPrecision"
                  aria-hidden="true"
                  className="shrink-0 [&_path]:[vector-effect:non-scaling-stroke]"
                >
                  {passing.map((l) => (
                    <path key={`p${l}`} d={`M${laneX(l)} 0V${ROW_H}`} stroke={laneColor(l)} />
                  ))}
                  {incoming && !outgoing.includes(lane) ? (
                    <path d={`M${laneX(lane)} 0V${MID_Y}`} stroke={laneColor(lane)} />
                  ) : null}
                  {incomingExtra.map((l) => (
                    <path
                      key={`i${l}`}
                      d={gitGraphIncomingLanePath(l, lane)}
                      stroke={laneColor(l)}
                    />
                  ))}
                  {outgoing.map((l) => (
                    <path
                      key={`o${l}`}
                      d={
                        incoming && l === lane
                          ? `M${laneX(lane)} 0V${ROW_H}`
                          : gitGraphLanePath(lane, l)
                      }
                      stroke={laneColor(l)}
                    />
                  ))}
                  {outgoing.length === 0 && commit.parents.length > 0 ? (
                    <path
                      d={`M${laneX(lane)} ${MID_Y}V${ROW_H}`}
                      stroke={laneColor(lane)}
                      strokeDasharray="2 2"
                    />
                  ) : null}
                  <circle
                    cx={laneX(lane)}
                    cy={MID_Y}
                    r={3.5}
                    stroke={laneColor(lane)}
                    fill={commit.parents.length > 1 ? "var(--background)" : laneColor(lane)}
                  />
                </svg>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  {refs ? (
                    <span
                      data-git-graph-ref=""
                      className="flex min-w-0 max-w-1/2 items-center gap-1 rounded-sm border border-border bg-muted/50 px-1 font-mono text-2xs"
                    >
                      <span className="truncate">{commit.refs[0]}</span>
                      {commit.refs.length > 1 ? (
                        <span className="shrink-0 text-muted-foreground">
                          +{commit.refs.length - 1}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                  <span className="min-w-0 flex-1 truncate" dir="auto">
                    {commit.subject}
                  </span>
                </span>
              </button>
              <InlineButton
                tone="muted"
                aria-label={`${copyLabel}: ${shortSha}`}
                aria-description={[commit.subject, refs, parentLabel].filter(Boolean).join(" · ")}
                onClick={() =>
                  void copyActiveReference(commitCopyTarget(commit.sha, messages), {
                    notifySuccess: true,
                  })
                }
              >
                <CopyIcon
                  aria-hidden
                  className="size-3 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                />
                <code>{shortSha}</code>
              </InlineButton>
            </SharedTooltipTrigger>
            {expanded ? (
              <div
                data-git-graph-details=""
                className="mx-2 mb-1.5 rounded-sm border border-border/70 bg-muted/20 py-0.5"
              >
                <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs">
                  <span className="font-medium">
                    <T>Changed files</T>
                  </span>
                  <InlineButton tone="muted" onClick={() => props.onOpenCommit(commit.sha)}>
                    <FileDiffIcon aria-hidden className="size-3" />
                    <T>Open diff</T>
                  </InlineButton>
                </div>
                <CommitFiles
                  environmentId={props.environmentId}
                  cwd={props.cwd}
                  sha={commit.sha}
                  onOpenCommit={props.onOpenCommit}
                />
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export default function GitGraphPanel(props: {
  threadRef: ScopedThreadRef;
  workspaceRevision: string | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { threadRef } = props;
  const config = useServerConfigs().get(threadRef.environmentId);
  const supported = config?.environment.capabilities.commitGraph === true;
  const thread = useQuietThreadShell(threadRef);
  const project = useProject(
    thread === null
      ? null
      : { environmentId: threadRef.environmentId, projectId: thread.projectId },
  );
  const checkoutCwd = thread?.worktreePath ?? project?.workspaceRoot ?? null;
  const fileAccess = useFilesystemReadAccess(threadRef.environmentId, messages);
  const activeCwd =
    supported && checkoutCwd !== null && fileAccess.canReadFiles ? checkoutCwd : null;
  const status = useEnvironmentQuery(
    activeCwd === null
      ? null
      : vcsEnvironment.status({
          environmentId: threadRef.environmentId,
          input: { cwd: activeCwd },
        }),
    messages,
  );
  const statusRevision = commitGraphStatusRevision(status.data);
  const graphAtom =
    activeCwd === null
      ? null
      : revisionedQuery(
          reviewEnvironment.commitGraph({
            environmentId: threadRef.environmentId,
            input: { cwd: activeCwd },
          }),
          props.workspaceRevision,
          statusRevision === undefined ? {} : { detail: statusRevision },
        );
  const graph = useEnvironmentQuery(graphAtom, messages);
  const [expandedSha, setExpandedSha] = useState<string | null>(null);

  useLiveRefresh(
    graph.data !== null && !graph.isPending
      ? () => {
          if (graph.isPending) return false;
          graph.refresh();
          return true;
        }
      : null,
    {
      enabled: activeCwd !== null,
      key: `git-graph:${threadRef.environmentId}:${checkoutCwd ?? ""}`,
      intervalMs: null,
    },
  );

  const openCommitInDiff = (sha: string) => {
    useDiffPanelStore.getState().selectCommit(threadRef, sha, null);
    useRightPanelStore.getState().open(threadRef, "diff");
  };

  if (config !== undefined && !supported) {
    return (
      <GitGraphMessage
        title={gt`Update this environment's T3 Code server to view the Git graph.`}
      />
    );
  }
  if (!fileAccess.canReadFiles && !fileAccess.isPending) {
    return (
      <GitGraphMessage title={fileAccess.error ?? gt`This connection cannot read host files.`} />
    );
  }
  const data = graph.data;
  if (!data?.commits.length) {
    if (graph.isPending || (!data && !graph.error))
      return <GitGraphMessage title={gt`Loading commit graph…`} />;
    return (
      <GitGraphMessage
        title={graph.error ?? (data?.isRepo ? gt`No commits yet` : gt`Not a Git repository`)}
        onRetry={graph.error === null ? undefined : graph.refresh}
      />
    );
  }

  const count = data.commits.length;
  const refreshLabel = graph.isPending ? gt`Refreshing…` : gt`Refresh`;
  return (
    <div
      data-git-graph-panel=""
      className="flex h-full min-h-0 flex-col"
      aria-busy={graph.isPending}
    >
      <header
        data-git-graph-header=""
        className="flex items-center justify-between gap-2 border-b border-border px-2 py-1 text-xs text-muted-foreground"
      >
        <span role="status" className="min-w-0 wrap-anywhere">
          <T>Commits</T> · {count}
          {data.truncated ? "+" : null}
        </span>
        <SharedTooltipTrigger
          label={refreshLabel}
          render={
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={refreshLabel}
              disabled={graph.isPending}
              onClick={graph.refresh}
            />
          }
        >
          <RefreshIcon refreshing={graph.isPending} />
        </SharedTooltipTrigger>
      </header>
      <GitGraphRows
        commits={data.commits}
        environmentId={threadRef.environmentId}
        cwd={activeCwd ?? checkoutCwd ?? ""}
        expandedSha={expandedSha}
        onToggleCommit={(sha) => setExpandedSha((current) => (current === sha ? null : sha))}
        onOpenCommit={openCommitInDiff}
      />
    </div>
  );
}
