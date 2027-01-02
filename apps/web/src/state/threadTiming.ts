import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ThreadTimingDetailInput,
  ThreadTimingOverviewInput,
} from "@t3tools/contracts/threadTiming";

import { useEnvironmentQuery } from "./query";
import { serverEnvironment } from "./server";

export function useThreadTimingOverview(
  environmentId: EnvironmentId | null,
  input: ThreadTimingOverviewInput,
) {
  return useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.threadTimingOverview({ environmentId, input }),
  );
}

export function useThreadTimingDetail(
  environmentId: EnvironmentId | null,
  input: ThreadTimingDetailInput | null,
) {
  return useEnvironmentQuery(
    environmentId === null || input === null
      ? null
      : serverEnvironment.threadTimingDetail({ environmentId, input }),
  );
}
