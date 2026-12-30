import type { ProviderDriverKind } from "@cctools/contracts/providerInstance";
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";
import { resolveRuntimeModeOption } from "./runtimeModeConfig";

/** Why Send is disabled in a chat, or null: Chat mode runs on Claude only. */
export function getChatModeSendBlockReason(
  {
    chatSubMode,
    selectedDriver,
  }: {
    chatSubMode: "chat" | "work";
    selectedDriver: ProviderDriverKind | null;
  },
  resolve: MessageResolver = mSource,
) {
  return chatSubMode === "chat" && selectedDriver !== "claudeAgent"
    ? resolve(msg("Chat mode supports Claude only. Pick a Claude model, or switch to Work."))
    : null;
}

/** The Access choices a Work chat offers. */
export function chatRuntimeModeOptions(resolve: MessageResolver = mSource) {
  return (["approval-required", "full-access"] as const).map((mode) =>
    resolveRuntimeModeOption(mode, resolve),
  );
}
