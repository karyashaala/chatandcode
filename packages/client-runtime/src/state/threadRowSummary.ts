import { mFallback, msg, part, plural } from "gt-i18n";
import type { M } from "gt-i18n";

import type { EnvironmentThreadShell } from "./models.ts";

import { isThreadWorking } from "./threadInbox.ts";

export function resolveChatRowSummary(
  thread: EnvironmentThreadShell,
  _options: { now: string },
  resolve: M = mFallback,
): { kind: "input" | "working" | "activity" | "messages"; text: string } | null {
  if (thread.hasPendingApprovals || thread.hasPendingUserInput) {
    return { kind: "input", text: resolve(msg("Input needed")) };
  }
  if (isThreadWorking(thread)) {
    return { kind: "working", text: resolve(msg("Working")) };
  }

  const counts = thread.activityCounts;
  if (counts.commands > 0) {
    return {
      kind: "activity",
      text: resolve(
        msg`${plural(
          { count: counts.commands },
          {
            one: part`Ran ${{ count: counts.commands }} command`,
            other: part`Ran ${{ count: counts.commands }} commands`,
          },
        )}`,
      ),
    };
  }
  if (counts.fileChanges > 0) {
    return {
      kind: "activity",
      text: resolve(
        msg`${plural(
          { count: counts.fileChanges },
          {
            one: part`Edited ${{ count: counts.fileChanges }} file`,
            other: part`Edited ${{ count: counts.fileChanges }} files`,
          },
        )}`,
      ),
    };
  }
  if (counts.searches > 0) {
    return {
      kind: "activity",
      text: resolve(
        msg`${plural(
          { count: counts.searches },
          {
            one: part`Searched ${{ count: counts.searches }} source`,
            other: part`Searched ${{ count: counts.searches }} sources`,
          },
        )}`,
      ),
    };
  }
  if (counts.otherTools > 0) {
    return {
      kind: "activity",
      text: resolve(
        msg`${plural(
          { count: counts.otherTools },
          {
            one: part`Used ${{ count: counts.otherTools }} tool`,
            other: part`Used ${{ count: counts.otherTools }} tools`,
          },
        )}`,
      ),
    };
  }
  if (counts.messages > 0) {
    return {
      kind: "messages",
      text: resolve(
        msg`${plural(
          { count: counts.messages },
          {
            one: part`${{ count: counts.messages }} message`,
            other: part`${{ count: counts.messages }} messages`,
          },
        )}`,
      ),
    };
  }

  return null;
}
