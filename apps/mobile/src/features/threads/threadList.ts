import type { EnvironmentThreadShell } from "@cctools/client-runtime/state/shell";
import {
  resolveThreadListStatus,
  THREAD_LIST_SETTLED_PAGE_COUNT,
  type ThreadListRowItem as SharedThreadListRowItem,
  type ThreadListVariant,
} from "@cctools/client-runtime/state/thread-list";
import {
  resolveSnoozePresets,
  type SnoozePreset,
} from "@cctools/client-runtime/state/thread-settled";
import type { EnvironmentId } from "@cctools/contracts/baseSchemas";
import type { SnoozePresetSetting } from "@cctools/contracts/settings";
import { mSource, msg, part as gtPart, plural } from "gt-react-native";

import type { MessageResolver } from "../../i18n/messages";
import type { PendingNewTask } from "../../state/use-pending-new-tasks";
import type { HomeListSection } from "../home/home-list-options";

export type ThreadListRowItem = SharedThreadListRowItem<PendingNewTask>;

export function isThreadListRowItem(value: { readonly type: string }): value is ThreadListRowItem {
  return (
    value.type === "list-thread" ||
    value.type === "list-group" ||
    value.type === "list-pending" ||
    value.type === "list-pinned-shelf" ||
    value.type === "list-active-shelf" ||
    value.type === "list-project-folder" ||
    value.type === "list-project-folder-more" ||
    value.type === "list-working-shelf" ||
    value.type === "list-snoozed-shelf" ||
    value.type === "list-settled-shelf"
  );
}

export function resolveThreadListSnoozePresetsByEnvironment(
  presetsByEnvironment: ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePresetSetting> | undefined>,
  now: string,
  resolve: MessageResolver,
  // Keep the memo keyed to the catalog even if its resolver retains its identity.
  _locale: string,
): ReadonlyMap<EnvironmentId, ReadonlyArray<SnoozePreset>> {
  const bySettings = new Map<
    ReadonlyArray<SnoozePresetSetting> | undefined,
    ReadonlyArray<SnoozePreset>
  >();
  const date = new Date(now);
  return new Map(
    Array.from(presetsByEnvironment, ([environmentId, settings]) => {
      let presets = bySettings.get(settings);
      if (!presets) {
        presets = resolveSnoozePresets(date, settings ? { presets: settings } : {}, resolve);
        bySettings.set(settings, presets);
      }
      return [environmentId, presets];
    }),
  );
}

export interface HomeSectionSummary {
  readonly count: number;
  readonly needsAttention: boolean;
}

/**
 * Counts and attention for the Home Chat / Code tabs. A side counts its
 * unsettled threads (settled ones only where the server can settle). Only the
 * side not on screen carries attention — the visible side's rows already show
 * it — and a ready or waiting thread never asks for it.
 */
export function resolveHomeSectionSummary(input: {
  readonly section: HomeListSection;
  readonly chatThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly codeThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly settlementEnvironmentIds?: ReadonlySet<EnvironmentId>;
}): { readonly chat: HomeSectionSummary; readonly code: HomeSectionSummary } {
  const summarize = (
    threads: ReadonlyArray<EnvironmentThreadShell>,
    visible: boolean,
  ): HomeSectionSummary => {
    let count = 0;
    let needsAttention = false;
    for (const thread of threads) {
      if (thread.archivedAt !== null || thread.lineage.relationshipToParent === "subagent") {
        continue;
      }
      const settled =
        (input.settlementEnvironmentIds?.has(thread.environmentId) ?? true) &&
        thread.settledOverride === "settled";
      if (!settled) count += 1;
      if (!visible && !needsAttention) {
        const status = resolveThreadListStatus(thread);
        needsAttention = status !== "ready" && status !== "waiting";
      }
    }
    return { count, needsAttention };
  };
  return {
    chat: summarize(input.chatThreads, input.section === "chat"),
    code: summarize(input.codeThreads, input.section === "code"),
  };
}

export function threadListShowMoreAccessibilityLabel(
  hiddenCount: number,
  resolve: MessageResolver = mSource,
): string {
  return resolve(
    msg`${plural(
      { count: Math.min(hiddenCount, THREAD_LIST_SETTLED_PAGE_COUNT) },
      {
        one: gtPart`Show ${{ count: Math.min(hiddenCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more settled thread`,
        other: gtPart`Show ${{ count: Math.min(hiddenCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more settled threads`,
      },
    )}`,
  );
}

export function threadListRowAccessibilityLabel(
  input: {
    readonly title: string;
    readonly variant: ThreadListVariant;
    readonly woke: boolean;
    readonly statusLabel: string | undefined;
    readonly timeLabel: string;
    readonly snoozeWakeLabel: string | undefined;
    readonly providerNameLabel: string | null;
    readonly hasQueuedMessages: boolean;
    readonly regeneratingTitle: boolean;
  },
  resolve: MessageResolver = mSource,
): string {
  // Mirrors the row's meta line: a card shows Woke, else its status, else the time.
  const meta =
    input.variant === "slim"
      ? (input.snoozeWakeLabel ?? input.timeLabel)
      : input.woke
        ? resolve(msg({ context: "thread came back from snooze" })`Woke`)
        : (input.statusLabel ?? input.timeLabel);
  // Leaves out empty parts, such as a ready row's time label while its Done is hidden.
  return [
    input.title,
    meta,
    input.providerNameLabel,
    input.hasQueuedMessages ? resolve(msg("messages queued to send")) : null,
    input.regeneratingTitle ? resolve(msg("regenerating title")) : null,
  ]
    .filter(Boolean)
    .join(", ");
}
