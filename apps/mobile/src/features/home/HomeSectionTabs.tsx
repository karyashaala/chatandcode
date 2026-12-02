import {
  resolveChatsProjectKeys,
  splitSidebarThreads,
} from "@cctools/client-runtime/state/projects";
import type { EnvironmentThreadShell } from "@cctools/client-runtime/state/shell";
import type { EnvironmentId } from "@cctools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { uuidv4 } from "../../lib/uuid";
import { useNavigationThreadShells, useProjects, useServerConfigs } from "../../state/entities";
import { threadListEnvironmentsAtom } from "../../state/presentation";
import { useSavedRemoteConnections } from "../../state/use-remote-environment-registry";
import { resolveHomeSectionSummary, type HomeSectionSummary } from "../threads/threadListV2";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { useHomeListOptions, useHomeListSection, type HomeListSection } from "./home-list-options";

/**
 * Attention dots read as the side they belong to: a chat waiting on you is
 * blue, code work that needs you is amber. Only the inactive side carries
 * one — the active side's rows are already on screen.
 */
const ATTENTION_DOT_CLASS: Record<HomeListSection, string> = {
  chat: "bg-blue-500",
  code: "bg-amber-500",
};

function SectionTab(props: {
  readonly label: string;
  readonly section: HomeListSection;
  readonly selectedSection: HomeListSection;
  readonly summary: HomeSectionSummary;
  readonly onSelect: (section: HomeListSection) => void;
}) {
  const gt = useGT();
  const selected = props.section === props.selectedSection;
  return (
    <Pressable
      accessibilityLabel={`${props.label}, ${props.summary.count}`}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      className="flex-row items-center gap-1.5 py-1"
      hitSlop={{ bottom: 10, left: 4, right: 4, top: 10 }}
      onPress={() => {
        if (!selected) props.onSelect(props.section);
      }}
      style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
    >
      {/* The underline is absolutely positioned so selecting a tab never
          changes the row's height or the labels' baseline. */}
      <View>
        <View className="flex-row items-baseline gap-1">
          <Text
            className={cn(
              "text-[17px] font-t3-bold",
              selected ? "text-foreground" : "text-foreground-muted",
            )}
          >
            {props.label}
          </Text>
          <Text className="text-[13px] tabular-nums text-foreground-muted">
            {props.summary.count}
          </Text>
        </View>
        {selected ? (
          <View className="absolute -bottom-1.5 h-0.5 w-full rounded-full bg-foreground" />
        ) : null}
      </View>
      {!selected && props.summary.needsAttention ? (
        <View
          accessibilityLabel={gt("{label} needs attention", { label: props.label })}
          className={cn("size-2 rounded-full", ATTENTION_DOT_CLASS[props.section])}
        />
      ) : null}
    </Pressable>
  );
}

/** The Chat / Code sides as underline tabs, sharing the header's brand row. */
export function HomeSectionTabs(props: {
  readonly section: HomeListSection;
  readonly chat: HomeSectionSummary;
  readonly code: HomeSectionSummary;
  readonly onSelect: (section: HomeListSection) => void;
}) {
  const gt = useGT();
  return (
    <View accessibilityRole="tablist" className="shrink-0 flex-row items-center gap-4">
      <SectionTab
        label={gt("Chat", { $context: "list of chats" })}
        section="chat"
        selectedSection={props.section}
        summary={props.chat}
        onSelect={props.onSelect}
      />
      <SectionTab
        label={gt("Code", { $context: "list of coding threads" })}
        section="code"
        selectedSection={props.section}
        summary={props.code}
        onSelect={props.onSelect}
      />
    </View>
  );
}

/** Tab counts follow the list's environment filter; chats have no project scope. */
export function useHomeSectionSummary(input: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly chatsProjectKeys: ReadonlySet<string>;
  readonly selectedEnvironmentId: EnvironmentId | null;
}) {
  const { section } = useHomeListSection();
  const { settlementEnvironmentIds } = useAtomValue(threadListEnvironmentsAtom);
  const { chatThreads, codeThreads } = splitSidebarThreads(
    input.threads.filter(
      (thread) =>
        input.selectedEnvironmentId === null ||
        thread.environmentId === input.selectedEnvironmentId,
    ),
    input.chatsProjectKeys,
  );
  return resolveHomeSectionSummary({ section, chatThreads, codeThreads, settlementEnvironmentIds });
}

/** Home's Chat / Code tabs for a header that sits outside the thread list (the iOS workspace title). */
export function WorkspaceHomeSectionTabs() {
  const { section, setSection } = useHomeListSection();
  const projects = useProjects();
  const serverConfigs = useServerConfigs();
  const threads = useNavigationThreadShells();
  const { savedConnectionsById } = useSavedRemoteConnections();
  const { options } = useHomeListOptions(
    new Set(Object.values(savedConnectionsById).map((connection) => connection.environmentId)),
  );
  const summary = useHomeSectionSummary({
    threads,
    chatsProjectKeys: resolveChatsProjectKeys(projects, serverConfigs),
    selectedEnvironmentId: options.selectedEnvironmentId,
  });
  return (
    <HomeSectionTabs
      section={section}
      chat={summary.chat}
      code={summary.code}
      onSelect={setSection}
    />
  );
}

/** On the Chat tab, Home's compose buttons start a chat instead of a task. */
export function useStartNewThread(startNewTask: () => void) {
  const { section } = useHomeListSection();
  const selectDetail = useSelectWorkspaceDetail();
  return section === "chat"
    ? () => selectDetail({ name: "Thread", params: { draft: { requestId: uuidv4(), chat: "1" } } })
    : startNewTask;
}
