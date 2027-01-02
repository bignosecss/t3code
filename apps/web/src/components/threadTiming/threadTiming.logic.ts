import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";

export const TIMING_DAY_OPTIONS = [7, 14, 30] as const;
export type ThreadTimingDays = (typeof TIMING_DAY_OPTIONS)[number];
export const DEFAULT_TIMING_DAYS: ThreadTimingDays = 14;

export const TIMING_VIEWS = ["ledger", "diagnosis", "timeline"] as const;
export type ThreadTimingView = (typeof TIMING_VIEWS)[number];
export const DEFAULT_TIMING_VIEW: ThreadTimingView = "ledger";

export interface ThreadTimingSearch {
  readonly env?: string;
  readonly thread?: string;
  readonly days: ThreadTimingDays;
  readonly view?: ThreadTimingView;
}

const PARAM_MAX_LENGTH = 200;

function cleanParam(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > PARAM_MAX_LENGTH ? trimmed.slice(0, PARAM_MAX_LENGTH) : trimmed;
}

function parseView(value: unknown): ThreadTimingView | undefined {
  return typeof value === "string" && (TIMING_VIEWS as ReadonlyArray<string>).includes(value)
    ? (value as ThreadTimingView)
    : undefined;
}

export function parseThreadTimingSearch(raw: Record<string, unknown>): ThreadTimingSearch {
  const parsedDays =
    typeof raw.days === "number"
      ? raw.days
      : typeof raw.days === "string" && raw.days.trim() !== ""
        ? Number(raw.days)
        : Number.NaN;
  const days = (TIMING_DAY_OPTIONS as ReadonlyArray<number>).includes(parsedDays)
    ? (parsedDays as ThreadTimingDays)
    : DEFAULT_TIMING_DAYS;
  const env = cleanParam(raw.env);
  const thread = cleanParam(raw.thread);
  const view = parseView(raw.view);
  return {
    ...(env === undefined ? {} : { env }),
    ...(thread === undefined ? {} : { thread }),
    days,
    ...(view === undefined ? {} : { view }),
  };
}

export function timingSearchFor(options: {
  readonly env?: EnvironmentId | string | undefined;
  readonly thread?: ThreadId | string | undefined;
  readonly days?: ThreadTimingDays | undefined;
  readonly view?: ThreadTimingView | undefined;
}): ThreadTimingSearch {
  return {
    ...(options.env === undefined ? {} : { env: String(options.env) }),
    ...(options.thread === undefined ? {} : { thread: String(options.thread) }),
    days: options.days ?? DEFAULT_TIMING_DAYS,
    ...(options.view === undefined ? {} : { view: options.view }),
  };
}

/** Picks the environment the page reads: an explicit connected one, then primary, then first. */
export function selectTimingEnvironment(
  connectedIds: ReadonlyArray<EnvironmentId>,
  asked: string | undefined,
  primary: EnvironmentId | null,
): EnvironmentId | null {
  if (asked !== undefined) {
    const match = connectedIds.find((id) => id === asked);
    if (match !== undefined) return match;
  }
  if (primary !== null && connectedIds.includes(primary)) return primary;
  return connectedIds[0] ?? null;
}
