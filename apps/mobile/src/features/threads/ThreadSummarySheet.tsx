import type { AtomCommandResult } from "@cctools/client-runtime/state/runtime";
import { threadSummaryView } from "@cctools/client-runtime/state/thread-summary";
import type { ScopedThreadRef } from "@cctools/contracts/environment";
import type { ThreadSummaryContent, ThreadSummaryResult } from "@cctools/contracts/threadSummary";
import { useAtomValue } from "@effect/atom-react";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { part, plural, T, useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ScreenContent } from "../../components/ui/ScreenContent";
import type { AppBarMenu } from "../../components/ui/AppBar.types";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { environmentPresentations } from "../../state/presentation";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { threadSummaryEnvironment } from "../../state/thread-summary";
import { environmentThreadShells } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";

const localTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function ThreadSummarySheet(props: StaticScreenProps<ScopedThreadRef>) {
  const target = props.route.params;
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(target.environmentId));
  // Mounted again each time the setting turns on, which counts as an opening.
  if (settings?.threadSummariesEnabled) return <EnabledThreadSummary target={target} />;
  // Nothing until this environment's settings load, so the sheet never flashes "off".
  return (
    <SummaryFrame>
      {settings === null ? null : (
        <Text className="pt-6 text-center text-sm text-foreground-muted">
          <T>Thread summaries are off. Turn them on in Settings → Labs.</T>
        </Text>
      )}
    </SummaryFrame>
  );
}

function SummaryFrame(props: {
  readonly menus?: ReadonlyArray<AppBarMenu>;
  readonly children?: ReactNode;
}) {
  const navigation = useNavigation();
  const gt = useGT();
  const insets = useSafeAreaInsets();
  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader title={gt`Summary`} onClose={() => navigation.goBack()} menus={props.menus} />
      <ScreenContent>
        <ScrollView
          nestedScrollEnabled
          className="flex-1"
          // UIKit must inset content beneath the floating translucent iOS header.
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-4 px-5 pt-2"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }}
        >
          {props.children}
        </ScrollView>
      </ScreenContent>
    </View>
  );
}

function EnabledThreadSummary({ target: ref }: { readonly target: ScopedThreadRef }) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, threadId } = ref;
  const target = { environmentId, input: { threadId } };
  const query = useEnvironmentQuery(threadSummaryEnvironment.summary(target));
  const readFresh = useAtomQueryRunner(threadSummaryEnvironment.summary, {
    refresh: true,
    reportFailure: false,
  });
  const canWrite = useAtomValue(
    threadSummaryEnvironment.writeSummary.permissionAtom(environmentId),
  );
  const writeSummary = useAtomCommand(threadSummaryEnvironment.writeSummary, {
    reportFailure: false,
  });
  const shell = useAtomValue(environmentThreadShells.quietThreadShellAtom(ref));
  const [starting, setStarting] = useState(false);
  const [sent, setSent] = useState<{
    readonly at: number;
    readonly mode: "update" | "rewrite";
    readonly result: AtomCommandResult<ThreadSummaryResult, unknown>;
  } | null>(null);
  // A pending look at a fresh answer. The opening's stays until a write is allowed; one whose
  // read failed waits for the query to answer again (a Retry, a poll).
  const [check, setCheck] = useState<{ opening: boolean; failed?: true } | null>({ opening: true });
  // Keyed on the run, not its completedAt: the server can re-stamp a settled run's completedAt.
  // Only that same run reopening (a retry) forgets it, so its second settle counts; another
  // run's queue hold that shows the older settled run again does not.
  const settledRunId =
    shell?.latestRun && shell.latestRun.completedAt !== null ? shell.latestRun.runId : null;
  // undefined until the shell first shows: a run already settled then is history, not a settle.
  const [lastSettledRunId, setLastSettledRunId] = useState(shell ? settledRunId : undefined);
  if (shell !== null && lastSettledRunId === undefined) {
    setLastSettledRunId(settledRunId);
  } else if (settledRunId !== null && settledRunId !== lastSettledRunId) {
    setLastSettledRunId(settledRunId);
    setCheck((current) => ({ opening: current?.opening ?? false }));
  } else if (
    settledRunId === null &&
    shell?.latestRun &&
    shell.latestRun.runId === lastSettledRunId
  ) {
    setLastSettledRunId(null);
  }

  // The last command's reply stands until a newer read lands: it holds Rule B's lock and a rejection.
  // Retired for good then, since `successResult` is null again while a later read runs or fails.
  if (sent !== null && (query.successResult?.timestamp ?? 0) >= sent.at) setSent(null);
  const data = sent?.result._tag === "Success" ? sent.result.value : query.data;
  const rejection =
    sent?.result._tag === "Failure"
      ? { mode: sent.mode, text: formatEnvironmentQueryError(sent.result.cause, m) }
      : null;
  const writing = starting || data?.run?._tag === "Running";
  const start = async (mode: "update" | "rewrite") => {
    if (writing) return;
    setStarting(true);
    setSent(null);
    const result = await writeSummary({ environmentId, input: { threadId, mode } });
    setSent({ at: Date.now(), mode, result });
    setStarting(false);
  };

  // A read already in flight can predate a settle, so each check starts a new one.
  const read = useEffectEvent((signal: AbortSignal) => {
    query.refresh();
    return readFresh(target, { signal });
  });
  const judge = useEffectEvent((answer: ThreadSummaryResult, opening: boolean) => {
    setCheck(null);
    if (threadSummaryView(answer, { opening }).shouldWrite) void start("update");
  });
  // A reconnecting environment answers with its saved copy, which is not fresh.
  const connected =
    useAtomValue(environmentPresentations.connectionPhaseAtom(environmentId)) === "connected";
  const awaitingAnswer = check?.failed === true && !query.isSuccess;
  // oxlint-disable-next-line chatandcode/no-unreasoned-state-sync -- refreshes at an opening or a newly settled run (or after a failed read, once the query answers again) and judges that fresh answer once; a poll or a write ending never starts a write
  useEffect(() => {
    if (check === null || !connected || awaitingAnswer) return;
    const controller = new AbortController();
    void read(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result._tag === "Failure") setCheck({ opening: check.opening, failed: true });
      else if (canWrite) judge(result.value, check.opening);
    });
    return () => controller.abort();
  }, [check, connected, canWrite, awaitingAnswer]);

  const view = data === null ? null : threadSummaryView(data, { opening: false });
  const summary = data?.summary ?? null;
  const failure = rejection?.text ?? (view?.state._tag === "Failed" ? view.state.detail : null);
  const writeDisabled = !canWrite || writing;

  return (
    <SummaryFrame
      menus={[
        {
          title: gt`Summary actions`,
          icon: "ellipsis",
          items: [
            {
              id: "update",
              title: gt`Update now`,
              disabled: writeDisabled,
              onPress: () => void start("update"),
            },
            {
              id: "rewrite",
              title: gt`Rewrite from the start`,
              disabled: writeDisabled,
              onPress: () => void start("rewrite"),
            },
          ],
        },
      ]}
    >
      <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
        {summary ? (
          <Text className="text-xs text-foreground-muted">
            {gt`Written ${{ time: localTime(summary.writtenAt) }}`}
          </Text>
        ) : null}
        {summary && view && view.turnsBehind > 0 ? (
          <Text className="text-xs text-foreground-muted">
            {gt`${plural(
              { count: view.turnsBehind },
              {
                one: part`${{ count: view.turnsBehind }} turn behind`,
                other: part`${{ count: view.turnsBehind }} turns behind`,
              },
            )}`}
          </Text>
        ) : null}
        {writing ? (
          <Text className="text-xs text-foreground-muted">
            {view?.state._tag === "Writing"
              ? gt`Writing… part ${{ index: view.state.part }} of ${{ total: view.state.parts }}`
              : gt`Writing…`}
          </Text>
        ) : null}
      </View>
      {failure !== null ? (
        <ErrorLine
          text={failure}
          disabled={writeDisabled}
          onRetry={() => void start(rejection?.mode ?? "update")}
        />
      ) : null}
      {/* Also over a kept answer: a failed read can leave an older reply holding the write lock. */}
      {query.error !== null ? <ErrorLine text={query.error} onRetry={query.refresh} /> : null}
      {view?.state._tag === "Paused" ? (
        <Text className="text-sm text-foreground-muted">
          {view.state.detail}{" "}
          {view.state.resumesAt ? gt`Until ${{ time: localTime(view.state.resumesAt) }}` : null}
        </Text>
      ) : null}
      {summary ? (
        <>
          <Section title={gt`Catch me up`}>
            <Text className="text-base text-foreground">{summary.catchUp}</Text>
          </Section>
          {summary.needsYou ? <NeedsYou needsYou={summary.needsYou} /> : null}
          {summary.afterThat ? (
            <Section title={gt`After that`}>
              <Text className="text-base text-foreground">{summary.afterThat}</Text>
            </Section>
          ) : null}
          <View>
            {summary.story.length > 0 ? (
              <Fold title={gt`How we got here`}>
                {summary.story.map((step, index) => (
                  // oxlint-disable-next-line react/no-array-index-key -- a model can repeat a line, and the list never reorders
                  <Text key={index} className="text-base text-foreground">
                    {`${index + 1}. ${step}`}
                  </Text>
                ))}
              </Fold>
            ) : null}
            {summary.decisions.length > 0 ? (
              <Fold title={gt`Decisions made`} count={summary.decisions.length}>
                {summary.decisions.map((decision, index) => {
                  const by =
                    decision.by === "you"
                      ? gt({ context: "who made a decision" })`You`
                      : gt({ context: "who made a decision" })`Agent`;
                  return (
                    <DetailRow
                      // oxlint-disable-next-line react/no-array-index-key -- a model can repeat a line, and the list never reorders
                      key={index}
                      text={decision.text}
                      detail={decision.why ? `${by} · ${decision.why}` : by}
                    />
                  );
                })}
              </Fold>
            ) : null}
            {summary.links.length > 0 ? (
              <Fold title={gt`Where things are`} count={summary.links.length}>
                {summary.links.map((link) => (
                  <DetailRow
                    key={`${link.label}:${link.target}`}
                    text={link.label}
                    detail={link.target}
                  />
                ))}
              </Fold>
            ) : null}
          </View>
        </>
      ) : writing || (data === null && query.error !== null) ? null : (
        <Text className="pt-6 text-center text-sm text-foreground-muted">
          {data === null ? <T>Loading…</T> : <T>No summary yet.</T>}
        </Text>
      )}
    </SummaryFrame>
  );
}

function ErrorLine(props: {
  readonly text: string;
  readonly disabled?: boolean;
  readonly onRetry: () => void;
}) {
  const gt = useGT();
  return (
    <View className="flex-row items-start justify-between gap-3">
      <Text className="min-w-0 flex-1 text-sm text-danger-foreground">{props.text}</Text>
      <Button size="compact" label={gt`Retry`} disabled={props.disabled} onPress={props.onRetry} />
    </View>
  );
}

function DetailRow(props: { readonly text: string; readonly detail: string }) {
  return (
    <View className="gap-0.5">
      <Text className="text-base text-foreground">{props.text}</Text>
      <Text className="text-sm text-foreground-muted">{props.detail}</Text>
    </View>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <View className="gap-1">
      <Text className="text-sm font-t3-medium text-foreground-muted">{title}</Text>
      {children}
    </View>
  );
}

function NeedsYou({
  needsYou,
}: {
  readonly needsYou: NonNullable<ThreadSummaryContent["needsYou"]>;
}) {
  const gt = useGT();
  return (
    <View className="gap-2.5 rounded-2xl border border-border bg-card-alt p-4">
      <Text className="text-sm font-t3-medium text-foreground-muted">{gt`Needs you`}</Text>
      <Text className="text-base font-t3-medium text-foreground">{needsYou.question}</Text>
      {needsYou.options.map((option) => (
        <View key={option.label} className="gap-0.5">
          <Text className="text-base font-t3-medium text-foreground">{option.label}</Text>
          <Text className="text-sm text-foreground-muted">{option.meaning}</Text>
        </View>
      ))}
      {needsYou.suggestion ? (
        <Text className="text-base text-foreground">{needsYou.suggestion}</Text>
      ) : null}
    </View>
  );
}

function Fold(props: {
  readonly title: string;
  readonly count?: number;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View className="border-t border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          props.count === undefined ? props.title : `${props.title}, ${props.count}`
        }
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        className="min-h-12 flex-row items-center gap-2 active:opacity-65"
      >
        <Text className="text-base font-t3-medium text-foreground">{props.title}</Text>
        {props.count === undefined ? null : (
          <Text className="text-sm text-foreground-muted">{props.count}</Text>
        )}
        <View className="flex-1" />
        <SymbolView
          name={open ? "chevron.up" : "chevron.down"}
          size={13}
          tintColorClassName="accent-icon-muted"
        />
      </Pressable>
      {open ? <View className="gap-3 pb-4">{props.children}</View> : null}
    </View>
  );
}
