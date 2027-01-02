import { createFileRoute } from "@tanstack/react-router";

import { ThreadTimingPage } from "../components/threadTiming/ThreadTimingPage";
import { parseThreadTimingSearch } from "../components/threadTiming/threadTiming.logic";

export const Route = createFileRoute("/_chat/timings")({
  validateSearch: (raw: Record<string, unknown>) => parseThreadTimingSearch(raw),
  component: ThreadTimingPage,
});
