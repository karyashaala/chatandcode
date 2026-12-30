import { scopedThreadKey } from "@cctools/client-runtime/environment";
import type { AtomCommandResult } from "@cctools/client-runtime/state/runtime";
import { threadSummaryView } from "@cctools/client-runtime/state/thread-summary";
import type { ScopedThreadRef } from "@cctools/contracts/environment";
import type { ThreadSummaryContent, ThreadSummaryResult } from "@cctools/contracts/threadSummary";
import { useAtomValue } from "@effect/atom-react";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon, EllipsisIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import { useEnvironmentSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { isLatestRunSettled } from "~/session-logic";
import { useQuietThreadShell } from "~/state/entities";
import { environmentPresentations } from "~/state/presentation";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { threadSummaryEnvironment } from "~/state/threadSummary";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { formatDayAwareTimestamp, formatUpcomingTimestamp } from "~/timestampFormat";
import { useUiStateStore } from "~/uiStateStore";

import { resolveThreadLastVisitedAt, resolveThreadStatusPill } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";

export function ThreadSummaryPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(threadRef.environmentId));
  // Nothing until this environment's settings load, so a restored tab never flashes "off".
  if (settings === null) return null;
  if (!settings.threadSummariesEnabled) {
    return (
      <p className="p-6 text-center text-sm text-muted-foreground">
        <T>Thread summaries are off. Turn them on in Settings → Labs.</T>
      </p>
    );
  }
  // Mounted again each time the setting turns on, which counts as an opening.
  return <EnabledThreadSummaryPanel threadRef={threadRef} />;
}

function EnabledThreadSummaryPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, threadId } = threadRef;
  const target = { environmentId, input: { threadId } };
  const timestampFormat = useEnvironmentSettings(environmentId, (s) => s.timestampFormat);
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
  const shell = useQuietThreadShell(threadRef);
  const localLastVisitedAt = useUiStateStore(
    (state) => state.threadLastVisitedAtById[scopedThreadKey(threadRef)],
  );
  const [starting, setStarting] = useState(false);
  const [sent, setSent] = useState<{
    readonly at: number;
    readonly mode: "update" | "rewrite";
    readonly result: AtomCommandResult<ThreadSummaryResult, unknown>;
  } | null>(null);
  // A pending look at a fresh answer. The opening's stays until a write is allowed; one whose
  // read failed waits for the query to answer again (a Retry, a poll).
  const [check, setCheck] = useState<{ opening: boolean; failed?: true } | null>({ opening: true });
  const settledRunId =
    shell?.latestRun && isLatestRunSettled(shell.latestRun, shell.runtime)
      ? shell.latestRun.runId
      : null;
  // undefined until the shell first shows: a run already settled then is history, not a settle.
  const [lastSettledRunId, setLastSettledRunId] = useState(shell ? settledRunId : undefined);
  if (shell !== null && lastSettledRunId === undefined) {
    setLastSettledRunId(settledRunId);
  } else if (settledRunId !== null && settledRunId !== lastSettledRunId) {
    setLastSettledRunId(settledRunId);
    setCheck((current) => ({ opening: current?.opening ?? false }));
  }

  // The last command's reply stands until a newer read lands: it holds Rule B's lock and a rejection.
  const reply = sent !== null && sent.at > query.dataUpdatedAt ? sent : null;
  const data = reply?.result._tag === "Success" ? reply.result.value : query.data;
  const rejection =
    reply?.result._tag === "Failure"
      ? { mode: reply.mode, text: formatEnvironmentQueryError(reply.result.cause, m) }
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
  const lastVisitedAt = resolveThreadLastVisitedAt(shell?.lastVisitedAt, localLastVisitedAt);
  const status =
    shell === null ? null : resolveThreadStatusPill({ thread: { ...shell, lastVisitedAt } });
  const writeDisabled = !canWrite || writing;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/60 px-3 py-1.5 text-xs text-muted-foreground">
        {status ? (
          <span className={cn("inline-flex items-center gap-1 font-medium", status.colorClass)}>
            <span aria-hidden className={cn("size-1.5 rounded-full", status.dotClass)} />
            {m(status.label)}
          </span>
        ) : null}
        {summary ? (
          <span>
            {gt`Written ${{ time: formatDayAwareTimestamp(summary.writtenAt, timestampFormat, undefined, undefined, m) }}`}
          </span>
        ) : null}
        {summary && view && view.turnsBehind > 0 ? (
          <span>
            {gt`${plural(
              { count: view.turnsBehind },
              {
                one: part`${{ count: view.turnsBehind }} turn behind`,
                other: part`${{ count: view.turnsBehind }} turns behind`,
              },
            )}`}
          </span>
        ) : null}
        {writing ? (
          <span>
            {view?.state._tag === "Writing"
              ? gt`Writing… part ${{ index: view.state.part }} of ${{ total: view.state.parts }}`
              : gt`Writing…`}
          </span>
        ) : null}
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                className="ms-auto"
                aria-label={gt`Summary actions`}
              />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem disabled={writeDisabled} onClick={() => void start("update")}>
              <T>Update now</T>
            </MenuItem>
            <MenuItem disabled={writeDisabled} onClick={() => void start("rewrite")}>
              <T>Rewrite from the start</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </header>
      {failure !== null ? (
        <div className="flex items-start justify-between gap-2 border-b border-border/60 px-3 py-2 text-xs">
          <p className="min-w-0 text-destructive-foreground">{failure}</p>
          <Button
            size="xs"
            variant="outline"
            disabled={writeDisabled}
            onClick={() => void start(rejection?.mode ?? "update")}
          >
            <T>Retry</T>
          </Button>
        </div>
      ) : null}
      {/* Also over a kept answer: a failed read can leave an older reply holding the write lock. */}
      {query.error !== null ? (
        <div className="flex items-start justify-between gap-2 border-b border-border/60 px-3 py-2 text-xs">
          <p className="min-w-0 text-destructive-foreground">{query.error}</p>
          <Button size="xs" variant="outline" onClick={query.refresh}>
            <T>Retry</T>
          </Button>
        </div>
      ) : null}
      {view?.state._tag === "Paused" ? (
        <p className="border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">
          {view.state.detail}{" "}
          {view.state.resumesAt
            ? gt`Until ${{ time: formatUpcomingTimestamp(view.state.resumesAt, timestampFormat, undefined, undefined, m) }}`
            : null}
        </p>
      ) : null}
      {summary ? (
        <ScrollArea scrollFade className="min-h-0 flex-1">
          <div className="flex flex-col gap-4 p-4 text-sm leading-relaxed">
            <Section title={gt`Catch me up`}>
              <p>{summary.catchUp}</p>
            </Section>
            {summary.needsYou ? <NeedsYou needsYou={summary.needsYou} /> : null}
            {summary.afterThat ? (
              <Section title={gt`After that`}>
                <p>{summary.afterThat}</p>
              </Section>
            ) : null}
            <div className="flex flex-col divide-y divide-border/60 border-y border-border/60">
              {summary.story.length > 0 ? (
                <Fold title={gt`How we got here`}>
                  <ol className="ms-4 flex list-decimal flex-col gap-2">
                    {summary.story.map((step, index) => (
                      // oxlint-disable-next-line react/no-array-index-key -- a model can repeat a line, and the list never reorders
                      <li key={index}>{step}</li>
                    ))}
                  </ol>
                </Fold>
              ) : null}
              {summary.decisions.length > 0 ? (
                <Fold title={gt`Decisions made`} count={summary.decisions.length}>
                  <ul className="flex flex-col gap-3">
                    {summary.decisions.map((decision, index) => (
                      // oxlint-disable-next-line react/no-array-index-key -- a model can repeat a line, and the list never reorders
                      <li key={index}>
                        <p>{decision.text}</p>
                        <p className="text-xs text-muted-foreground">
                          {decision.by === "you"
                            ? gt({ context: "who made a decision" })`You`
                            : gt({ context: "who made a decision" })`Agent`}
                          {decision.why ? ` · ${decision.why}` : null}
                        </p>
                      </li>
                    ))}
                  </ul>
                </Fold>
              ) : null}
              {summary.links.length > 0 ? (
                <Fold title={gt`Where things are`} count={summary.links.length}>
                  <ul className="flex flex-col gap-3">
                    {summary.links.map((link) => (
                      <li key={`${link.label}:${link.target}`}>
                        <p>{link.label}</p>
                        <p className="text-xs break-all text-muted-foreground">{link.target}</p>
                      </li>
                    ))}
                  </ul>
                </Fold>
              ) : null}
            </div>
          </div>
        </ScrollArea>
      ) : writing || (data === null && query.error !== null) ? null : (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {data === null ? <T>Loading…</T> : <T>No summary yet.</T>}
        </p>
      )}
    </div>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function NeedsYou({
  needsYou,
}: {
  readonly needsYou: NonNullable<ThreadSummaryContent["needsYou"]>;
}) {
  const gt = useGT();
  return (
    <section className="flex flex-col gap-2 rounded-lg border bg-accent/30 p-3">
      <h3 className="text-xs font-medium text-muted-foreground">{gt`Needs you`}</h3>
      <p className="font-medium">{needsYou.question}</p>
      {needsYou.options.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {needsYou.options.map((option) => (
            <li key={option.label}>
              <p className="font-medium">{option.label}</p>
              <p className="text-muted-foreground">{option.meaning}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {needsYou.suggestion ? <p>{needsYou.suggestion}</p> : null}
    </section>
  );
}

function Fold({
  title,
  count,
  children,
}: {
  readonly title: string;
  readonly count?: number;
  readonly children: ReactNode;
}) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex w-full items-center gap-1.5 py-2.5 text-left text-xs font-medium text-muted-foreground hover:text-foreground">
        <span>{title}</span>
        {count === undefined ? null : <span className="tabular-nums opacity-70">{count}</span>}
        <ChevronRightIcon
          aria-hidden
          className="ms-auto size-3.5 shrink-0 transition-transform group-data-panel-open:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="pb-3">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
