import { mFallback, msg } from "gt-i18n";
import type { M } from "gt-i18n";

/** Hero heading, sub-line and composer placeholder for a chat in each mode. */
export function resolveChatComposerCopy(chatSubMode: "chat" | "work", resolve: M = mFallback) {
  return chatSubMode === "work"
    ? {
        heading: resolve(msg("What should we work on?")),
        subLine: resolve(msg("All tools on your Mac, in the shared Chats folder.")),
        placeholder: resolve(msg("Describe the task…")),
      }
    : {
        heading: resolve(msg("What do you want to know?")),
        subLine: resolve(msg("Search only. Nothing on your Mac is read or changed.")),
        placeholder: resolve(msg("Ask anything…")),
      };
}
