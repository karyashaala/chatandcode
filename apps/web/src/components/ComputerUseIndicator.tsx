import { useAtom, useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@cctools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@cctools/client-runtime/state/shell";
import { isListedThreadLineage } from "@cctools/contracts/orchestrationV2";
import { type ScopedThreadRef } from "@cctools/contracts/environment";
import { type ToolActivitySurface } from "@cctools/contracts/providerRuntime";
import { useNavigate } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import { part, plural, useGT } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon, GlobeIcon, MonitorIcon } from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";

import { cn } from "../lib/utils";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { environmentThreadShells } from "../state/threads";
import { buildThreadRouteParams } from "../threadRoutes";
import { Button } from "./ui/button";
import { Popover, PopoverClose, PopoverPopup, PopoverTrigger } from "./ui/popover";

interface ComputerUseThread {
  readonly key: string;
  readonly ref: ScopedThreadRef;
  readonly title: string;
  readonly surface: ToolActivitySurface;
  /** The runs driving it, its subagents' included. */
  readonly runKeys: ReadonlyArray<string>;
}

const SLIDE_TO_HIDE_PX = 24;

function sameComputerUseThreads(
  left: ReadonlyArray<ComputerUseThread>,
  right: ReadonlyArray<ComputerUseThread>,
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (thread, index) =>
        thread.key === right[index]?.key &&
        thread.title === right[index]?.title &&
        thread.surface === right[index]?.surface &&
        thread.runKeys.join("\n") === right[index]?.runKeys.join("\n"),
    )
  );
}

// Shared by the chat and modal mounts, so moving between them keeps it put away. Keyed by run:
// a run that starts after the bubble was put away brings it back.
const putAwayRunKeysAtom = Atom.make<ReadonlySet<string> | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("web-computer-use-put-away"),
);

let previousComputerUseThreads: ReadonlyArray<ComputerUseThread> = [];
// Reads every thread, tag-hidden ones included: what drives the user's machine is never filtered out.
const computerUseThreadsAtom = Atom.make((get) => {
  const liveEnvironmentIds = get(liveShellEnvironmentIdsAtom);
  const shellsByKey = new Map<string, EnvironmentThreadShell>();
  for (const ref of get(environmentThreadShells.threadRefsAtom)) {
    const shell = get(environmentThreadShells.quietThreadShellAtom(ref));
    if (shell !== null) shellsByKey.set(scopedThreadKey(ref), shell);
  }
  const threadsByKey = new Map<string, ComputerUseThread>();
  for (const [shellKey, shell] of shellsByKey) {
    const surface = shell.source.activeRunToolSurface ?? null;
    if (surface === null || shell.archivedAt !== null) continue;
    if (!liveEnvironmentIds.has(shell.environmentId)) continue;
    // Subagents and side chats live in their root thread's view, so that is the one to open.
    const ref = scopeThreadRef(
      shell.environmentId,
      isListedThreadLineage(shell.lineage) ? shell.id : shell.lineage.rootThreadId,
    );
    const key = scopedThreadKey(ref);
    const previous = threadsByKey.get(key);
    threadsByKey.set(key, {
      key,
      ref,
      title: shellsByKey.get(key)?.title ?? shell.title,
      surface: previous?.surface === "computer" ? "computer" : surface,
      runKeys: [...(previous?.runKeys ?? []), `${shellKey}:${shell.source.activeRunId}`],
    });
  }
  const next = [...threadsByKey.values()];
  if (sameComputerUseThreads(previousComputerUseThreads, next)) return previousComputerUseThreads;
  previousComputerUseThreads = next;
  return next;
}).pipe(Atom.withLabel("web-computer-use-threads"));

/**
 * Names the threads using the browser or computer, from any screen, and opens the one picked.
 * `className` positions it; by default it sits under the window's title bar, as top toasts do.
 */
export function ComputerUseIndicator({
  hidden = false,
  className,
}: {
  hidden?: boolean;
  className?: string;
}) {
  const threads = useAtomValue(computerUseThreadsAtom);
  if (hidden || threads.length === 0) return null;
  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 top-[calc(var(--workspace-topbar-height)+0.5rem)] z-100 flex justify-center px-4",
        className,
      )}
    >
      <ComputerUseBubble threads={threads} />
    </div>
  );
}

function ComputerUseBubble({ threads }: { threads: ReadonlyArray<ComputerUseThread> }) {
  const gt = useGT();
  const navigate = useNavigate();
  const [putAwayRunKeys, setPutAwayRunKeys] = useAtom(putAwayRunKeysAtom);
  const runKeys = threads.flatMap((thread) => thread.runKeys);
  const putAway = putAwayRunKeys !== null && runKeys.every((runKey) => putAwayRunKeys.has(runKey));
  const surface = threads.some((thread) => thread.surface === "computer") ? "computer" : "browser";
  const SurfaceIcon = surface === "computer" ? MonitorIcon : GlobeIcon;
  const label = surface === "computer" ? gt`Using your computer` : gt`Using your browser`;
  const putAwayBubble = () => setPutAwayRunKeys(new Set(runKeys));

  const startSlide = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const bubble = event.currentTarget;
    const startY = event.clientY;
    function move(moveEvent: PointerEvent) {
      // A release outside the window sends no pointerup.
      if (moveEvent.buttons === 0) return end();
      const rise = startY - moveEvent.clientY;
      bubble.style.translate = `0 ${-Math.max(0, rise)}px`;
      if (rise < SLIDE_TO_HIDE_PX) return;
      end();
      putAwayBubble();
    }
    function end() {
      bubble.style.translate = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  if (putAway) {
    return (
      <div className="pointer-events-auto rounded-full bg-popover p-0.5 shadow-lg/5 [-webkit-app-region:no-drag]">
        <Button
          type="button"
          size="xs-pill"
          variant="ghost"
          aria-label={label}
          onClick={() => setPutAwayRunKeys(null)}
        >
          <SurfaceIcon />
          <ChevronDownIcon />
        </Button>
      </div>
    );
  }

  const summary =
    threads.length === 1
      ? (threads[0]?.title ?? "")
      : gt`${plural(
          { count: threads.length },
          {
            one: part`${{ count: threads.length }} thread`,
            other: part`${{ count: threads.length }} threads`,
          },
        )}`;
  return (
    <div
      className="pointer-events-auto flex max-w-full touch-none select-none items-center gap-0.5 rounded-full bg-popover p-0.5 shadow-lg/5 [-webkit-app-region:no-drag]"
      onPointerDown={startSlide}
    >
      <Popover>
        <PopoverTrigger
          render={
            <Button type="button" size="sm-pill" variant="ghost" className="min-w-0 shrink" />
          }
        >
          <SurfaceIcon />
          <span className="shrink-0">{label}</span>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <span className="max-w-48 truncate">{summary}</span>
          <ChevronDownIcon />
        </PopoverTrigger>
        <PopoverPopup padding="compact">
          <div className="flex max-w-80 flex-col">
            {threads.map((thread) => {
              const ThreadIcon = thread.surface === "computer" ? MonitorIcon : GlobeIcon;
              return (
                <PopoverClose
                  key={thread.key}
                  render={
                    <Button type="button" size="sm" variant="ghost" className="justify-start" />
                  }
                  onClick={() =>
                    void navigate({
                      to: "/$environmentId/$threadId",
                      params: buildThreadRouteParams(thread.ref),
                    })
                  }
                >
                  <ThreadIcon />
                  <span className="truncate">{thread.title}</span>
                </PopoverClose>
              );
            })}
          </div>
        </PopoverPopup>
      </Popover>
      <Button
        type="button"
        size="icon-xs-pill"
        variant="ghost"
        aria-label={gt`Hide`}
        onClick={putAwayBubble}
      >
        <ChevronUpIcon />
      </Button>
    </div>
  );
}
