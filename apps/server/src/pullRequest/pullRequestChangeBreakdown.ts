import type { PullRequestChangeBreakdown } from "@cctools/contracts/pullRequest";
import { summarizeChangedFiles } from "@cctools/shared/changedFileKind";
import type { ProviderFileStats } from "@cctools/source-control-core/server/PullRequestProvider";

export function toChangeBreakdown(stats: ProviderFileStats): PullRequestChangeBreakdown {
  if (stats.truncated) return null;
  return summarizeChangedFiles(stats.files);
}
