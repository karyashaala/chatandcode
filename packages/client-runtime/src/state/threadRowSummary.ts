import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

import type { EnvironmentThreadShell } from "./models.ts";

import { isThreadWorking } from "./threadInbox.ts";

export function resolveChatRowSummary(
  thread: EnvironmentThreadShell,
  _options: { now: string },
  resolve: MFunctionType = mFallback,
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
        msg("{count, plural, one {Ran {count} command} other {Ran {count} commands}}", {
          count: counts.commands,
        }),
      ),
    };
  }
  if (counts.fileChanges > 0) {
    return {
      kind: "activity",
      text: resolve(
        msg("{count, plural, one {Edited {count} file} other {Edited {count} files}}", {
          count: counts.fileChanges,
        }),
      ),
    };
  }
  if (counts.searches > 0) {
    return {
      kind: "activity",
      text: resolve(
        msg("{count, plural, one {Searched {count} source} other {Searched {count} sources}}", {
          count: counts.searches,
        }),
      ),
    };
  }
  if (counts.otherTools > 0) {
    return {
      kind: "activity",
      text: resolve(
        msg("{count, plural, one {Used {count} tool} other {Used {count} tools}}", {
          count: counts.otherTools,
        }),
      ),
    };
  }
  if (counts.messages > 0) {
    return {
      kind: "messages",
      text: resolve(
        msg("{count, plural, one {{count} message} other {{count} messages}}", {
          count: counts.messages,
        }),
      ),
    };
  }

  return null;
}
