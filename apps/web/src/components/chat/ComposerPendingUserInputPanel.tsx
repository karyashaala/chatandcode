import { MessageId, type RuntimeRequestId, ThreadId } from "@cctools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@cctools/contracts/environment";
import { scopeThreadRef } from "@cctools/client-runtime/environment";
import { thrownErrorMessage } from "@cctools/client-runtime/errors";
import { squashAtomCommandFailure } from "@cctools/client-runtime/state/runtime";
import { runCommandCard } from "@cctools/client-runtime/state/thread-requests";
import { useNavigate } from "@tanstack/react-router";
import { ExternalLinkIcon, PaperclipIcon, PlayIcon } from "lucide-react";
import { markdownFieldsDirection, markdownProseDirection, textDirection } from "~/textDirection";
import { msg, useGT, useMessages } from "gt-react";
import * as Option from "effect/Option";
import {
  memo,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { BackgroundThreadContext } from "./backgroundThread";
import { useStableCallback } from "~/hooks/useStableCallback";
import { type PendingUserInput } from "../../session-logic";
import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  type PendingUserInputAnswer,
  type PendingUserInputDraftAnswer,
} from "@cctools/client-runtime/state/pending-user-input";
import { derivePendingUserInputProgress } from "../../pendingUserInput";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox, CheckboxMark } from "../ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Kbd } from "../ui/kbd";
import { cn, isMacPlatform } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { useEnvironmentShellStatus } from "~/state/shell";
import { threadEnvironment, useEnvironmentThread } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import {
  buildThreadRouteParams,
  isThreadRouteSnapshotAuthoritative,
  resolveThreadRouteRenderState,
} from "~/threadRoutes";
import { Textarea } from "../ui/textarea";
import { isEditableFocused } from "~/lib/editableFocus";
import { isElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { isInSideChatPane } from "~/lib/sideChatPane";
import { ComposerBanner } from "./ComposerBanner";
import { ESCAPE_LAYER_SELECTOR } from "./composerFocusRedirect";
import ChatMarkdown from "../ChatMarkdown";

interface PendingUserInputPanelProps {
  embedded?: boolean;
  pendingUserInputs: PendingUserInput[];
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  disabled?: boolean;
  respondingRequestIds: RuntimeRequestId[];
  answers: Record<string, PendingUserInputDraftAnswer>;
  questionIndex: number;
  /** False when the option could not be taken; the panel then neither selects nor advances. */
  onToggleOption: (questionId: string, optionValue: string) => boolean;
  onAdvance: () => void;
  onDismiss: (requestId: RuntimeRequestId) => void;
  /**
   * Sends answers at once: a button, a shortcut, "Explain more" or a choice card's Send. A one-tap
   * reply sets the answer box's text and attachments aside instead of dropping or sending them.
   */
  onRespond: (
    requestId: RuntimeRequestId,
    answers: Record<string, PendingUserInputAnswer>,
    options?: { readonly setAnswerAside: true },
  ) => void;
  onPickMany: (questionId: string, pickMany: boolean) => void;
  /** Replaces the answer box's text, as "Undo my edits" does with a text card's draft. */
  onSetAnswer: (questionId: string, text: string) => void;
  /** Opens the composer's file picker, whose files go with the answer; absent when it can't attach. */
  onAttach?: () => void;
}

// Sent to the agent, so they stay English.
const EXPLAIN_MORE_REPLY = "Can you explain these more simply first?";
const LOOKS_GOOD_REPLY = "looks good";
const STEPS_DONE_REPLY = "Done";
const STEPS_WRONG_REPLY = "Something looks wrong: ";
const HOLD_TO_CONFIRM_MS = 1500;

export const ComposerPendingUserInputPanel = memo(function ComposerPendingUserInputPanel({
  embedded = false,
  pendingUserInputs,
  cwd,
  threadRef,
  disabled = false,
  respondingRequestIds,
  answers,
  questionIndex,
  onToggleOption,
  onAdvance,
  onDismiss,
  onRespond,
  onPickMany,
  onSetAnswer,
  onAttach,
}: PendingUserInputPanelProps) {
  if (pendingUserInputs.length === 0) return null;
  const activePrompt = pendingUserInputs[0];
  if (!activePrompt) return null;

  return (
    <ComposerPendingUserInputCard
      key={activePrompt.requestId}
      embedded={embedded}
      prompt={activePrompt}
      cwd={cwd}
      threadRef={threadRef}
      disabled={disabled}
      isResponding={respondingRequestIds.includes(activePrompt.requestId)}
      answers={answers}
      questionIndex={questionIndex}
      onToggleOption={onToggleOption}
      onAdvance={onAdvance}
      onDismiss={onDismiss}
      onRespond={onRespond}
      onPickMany={onPickMany}
      onSetAnswer={onSetAnswer}
      onAttach={onAttach}
    />
  );
});

const ComposerPendingUserInputCard = memo(function ComposerPendingUserInputCard({
  embedded,
  prompt,
  cwd,
  threadRef,
  disabled,
  isResponding,
  answers,
  questionIndex,
  onToggleOption,
  onAdvance,
  onDismiss,
  onRespond,
  onPickMany,
  onSetAnswer,
  onAttach,
}: {
  embedded: boolean;
  prompt: PendingUserInput;
  cwd: string | undefined;
  threadRef: ScopedThreadRef;
  disabled: boolean;
  isResponding: boolean;
  answers: Record<string, PendingUserInputDraftAnswer>;
  questionIndex: number;
  onToggleOption: (questionId: string, optionValue: string) => boolean;
  onAdvance: () => void;
  onDismiss: PendingUserInputPanelProps["onDismiss"];
  onRespond: PendingUserInputPanelProps["onRespond"];
  onPickMany: PendingUserInputPanelProps["onPickMany"];
  onSetAnswer: PendingUserInputPanelProps["onSetAnswer"];
  onAttach: PendingUserInputPanelProps["onAttach"];
}) {
  const gt = useGT();
  // Message-mode requests remain answerable after their provider turn ends.
  const canRespond = prompt.responseCapability !== "not_resumable";
  const responseDisabled = disabled || isResponding || !canRespond;
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const questionTextId = useId();
  const advance = useStableCallback(onAdvance);
  const [optimisticSingleSelect, setOptimisticSingleSelect] = useState<{
    questionId: string;
    optionValue: string;
  } | null>(null);
  const [collapsedQuestionId, setCollapsedQuestionId] = useState<string | null>(null);
  const [triedIt, setTriedIt] = useState(false);
  const [doneSteps, setDoneSteps] = useState<ReadonlySet<number>>(() => new Set());
  // Null while the "Something looks wrong" box is closed.
  const [wrongText, setWrongText] = useState<string | null>(null);
  // Keep question identity stable for its shortcut listener.
  const progress = derivePendingUserInputProgress(prompt.questions, answers, questionIndex);
  const activeQuestion = progress.activeQuestion;
  const customAnswerActive = progress.customAnswer.trim().length > 0;
  // Read before later hooks to preserve the question's compiler cache.
  const draftSelectedOptions = activeQuestion?.options.map(
    (option) =>
      !customAnswerActive && progress.selectedOptionValues.includes(option.value ?? option.label),
  );
  const isCollapsed = collapsedQuestionId !== null && collapsedQuestionId === activeQuestion?.id;

  if (
    optimisticSingleSelect &&
    activeQuestion &&
    !activeQuestion.multiSelect &&
    (optimisticSingleSelect.questionId !== activeQuestion.id ||
      (!customAnswerActive &&
        progress.selectedOptionValues.includes(optimisticSingleSelect.optionValue)))
  ) {
    setOptimisticSingleSelect(null);
  }

  // oxlint-disable-next-line chatandcode/no-unreasoned-state-sync -- clears the auto-advance timer when the question changes, input is disabled, or the panel unmounts
  useEffect(() => {
    const clearAutoAdvance = () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
    };
    if (responseDisabled || activeQuestion?.id === undefined) clearAutoAdvance();
    return clearAutoAdvance;
  }, [activeQuestion?.id, responseDisabled]);

  // oxlint-disable-next-line chatandcode/no-unreasoned-state-sync -- typing replaces the picked option, so it stops that option's auto-advance timer
  useEffect(() => {
    if (progress.customAnswer.length === 0 || autoAdvanceTimerRef.current === null) return;
    window.clearTimeout(autoAdvanceTimerRef.current);
    autoAdvanceTimerRef.current = null;
  }, [progress.customAnswer]);

  // The panel's own window: a thread pop-out has its own keys and focus.
  const ownerDocument = useOwnerWindow().document;

  const handleOptionSelection = (questionId: string, optionValue: string) => {
    if (disabled || isResponding) return;
    // A choice card waits for its Send, so a note can go with the pick.
    if (activeQuestion?.multiSelect || activeQuestion?.card === "choice") {
      onToggleOption(questionId, optionValue);
      return;
    }
    if (!onToggleOption(questionId, optionValue)) return;
    setOptimisticSingleSelect({ questionId, optionValue });
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
    }
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      const hadFocus = optionsRef.current?.contains(ownerDocument.activeElement) ?? false;
      flushSync(advance);
      // The next question's options replace the focused one, so focus would fall to <body>.
      const options = optionsRef.current;
      if (!hadFocus || !options || options.contains(ownerDocument.activeElement)) return;
      (
        options.querySelector<HTMLElement>('[aria-pressed="true"]') ??
        options.querySelector<HTMLElement>("button")
      )?.focus();
    }, 200);
  };

  const selectOptionFromShortcut = useEffectEvent(handleOptionSelection);
  const backgroundThread = use(BackgroundThreadContext);
  // Buttons and confirm cards send on tap and show no digit hints, so digits keep typing.
  const shortcutOptionCount =
    activeQuestion &&
    activeQuestion.card !== "buttons" &&
    activeQuestion.card !== "confirm" &&
    !responseDisabled &&
    !isCollapsed &&
    !backgroundThread
      ? Math.min(activeQuestion.options.length, 9)
      : 0;
  const answerBoxFocused = useSyncExternalStore(
    (onChange) => subscribeToDocumentFocus(ownerDocument, onChange),
    () => isComposerEditorElement(ownerDocument.activeElement),
  );
  const shortcutBadgePrefix =
    shortcutOptionCount > 0 && answerBoxFocused
      ? isMacPlatform(navigator.platform)
        ? "⌥"
        : "Alt+"
      : "";

  // oxlint-disable-next-line chatandcode/no-unreasoned-state-sync -- subscribes a document keydown listener for digit shortcuts while a question is answerable
  useEffect(() => {
    if (!activeQuestion || shortcutOptionCount === 0) return;
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (isInSideChatPane(target)) return;
      // Focus starts in the answer box, where a bare digit types, so a modifier selects there.
      let digit: number;
      if (isComposerEditorElement(target)) {
        digit = answerBoxShortcutDigit(event);
      } else {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (isEditableFocused(target)) return;
        if (
          isElementOfAnyWindow(target) &&
          target.closest(
            '[role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"], [role="combobox"], [data-slot$="popup"]',
          )
        ) {
          return;
        }
        digit = Number.parseInt(event.key, 10);
      }
      if (Number.isNaN(digit) || digit < 1 || digit > 9) return;
      const optionIndex = digit - 1;
      if (optionIndex >= activeQuestion.options.length) return;
      const option = activeQuestion.options[optionIndex];
      if (!option) return;
      if (ownerDocument.querySelector(ESCAPE_LAYER_SELECTOR) !== null) return;
      event.preventDefault();
      if (event.repeat) return;
      selectOptionFromShortcut(activeQuestion.id, option.value ?? option.label);
    };
    ownerDocument.addEventListener("keydown", handler);
    return () => ownerDocument.removeEventListener("keydown", handler);
  }, [activeQuestion, shortcutOptionCount, ownerDocument]);

  if (!activeQuestion) {
    return null;
  }

  const promptDirection = markdownFieldsDirection(
    prompt.questions.flatMap((question) => [
      question.header,
      question.question,
      ...question.options.flatMap((option) => [option.label, option.description ?? ""]),
    ]),
  );
  const questionTextAlign = promptDirection === "rtl" ? "text-right" : "text-left";
  const askCard = activeQuestion.card;
  const choice = askCard === "choice";
  // A choice card shows all its parts; any other card shows one question at a time.
  const shownQuestions = choice ? prompt.questions : [activeQuestion];
  const title =
    askCard === undefined ? activeQuestion.question : (prompt.title ?? activeQuestion.question);
  const choiceAnswers = choice ? buildPendingUserInputAnswers(prompt.questions, answers) : null;
  const draft = askCard === "text" ? activeQuestion.initialAnswer : undefined;
  const edit = progress.customAnswer.trim();
  const draftEdited = draft !== undefined && edit !== draft.trim();
  const respond = (text: string) => {
    if (responseDisabled) return;
    onRespond(prompt.requestId, { [activeQuestion.id]: text }, { setAnswerAside: true });
  };
  const chips = [
    ...(choice ? [{ label: gt`Explain more`, reply: EXPLAIN_MORE_REPLY }] : []),
    ...(activeQuestion.shortcuts ?? []).map((shortcut) => ({ label: shortcut, reply: shortcut })),
  ];
  const pickMany = answers[activeQuestion.id]?.pickMany === true;

  const renderOptions = (question: PendingUserInput["questions"][number]) => {
    const multiSelect = choice
      ? question.multiSelect || answers[question.id]?.pickMany === true
      : question.multiSelect;
    return (
      // Rows span the header row's width so the radios align with the question text and the shortcut column sits under the dismiss button.
      <div
        ref={optionsRef}
        role="group"
        aria-labelledby={choice ? undefined : questionTextId}
        className="-ms-2 mt-1.5 sm:-ms-1.5"
      >
        {question.options.map((option, index) => {
          const optionValue = option.value ?? option.label;
          const isOptimisticallySelected =
            optimisticSingleSelect?.questionId === question.id &&
            optimisticSingleSelect.optionValue === optionValue;
          const isSelected = choice
            ? isPendingUserInputOptionSelected(question, answers[question.id], optionValue)
            : isOptimisticallySelected || draftSelectedOptions?.[index] === true;
          const className = cn(
            questionTextAlign,
            "group flex w-full items-start gap-2.5 rounded-md bg-transparent py-1.5 ps-2 sm:ps-1.5 outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25",
            isSelected ? "text-foreground" : "text-foreground/70 hover:bg-muted/30",
            (disabled || isResponding) && "opacity-50 cursor-not-allowed",
            !disabled && !isResponding && "cursor-pointer",
          );
          // The h-5 slots match the label's line box, so the indicator and shortcut stay on its first line.
          const content = (
            <>
              <span className="pointer-events-none flex h-5 shrink-0 items-center">
                {multiSelect ? (
                  <CheckboxMark checked={isSelected} />
                ) : (
                  <OptionRadio checked={isSelected} />
                )}
              </span>
              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                <span className="text-sm font-medium" dir={textDirection(option.label)}>
                  {choice ? `${String.fromCharCode(65 + index)} · ${option.label}` : option.label}
                  {choice && option.recommended ? (
                    <>
                      {" "}
                      <Badge variant="info" size="sm">
                        {gt`Recommended`}
                      </Badge>
                    </>
                  ) : null}
                </span>
                {option.description && option.description !== option.label ? (
                  <span
                    className="text-secondary-label text-2xs"
                    dir={textDirection(option.description)}
                  >
                    {option.description}
                  </span>
                ) : null}
              </div>
              {/* Not `shortcutOptionCount`: it also drops to 0 while responding or under Settings, which would rewrap the rows. */}
              {question.id === activeQuestion.id && index < 9 && !embedded ? (
                <span className="flex h-5 min-w-7 shrink-0 items-center justify-end sm:min-w-6">
                  <Kbd>{`${shortcutBadgePrefix}${index + 1}`}</Kbd>
                </span>
              ) : null}
            </>
          );
          // The preview sits outside the button: it can hold links, and a click on a single-select option advances.
          return (
            // oxlint-disable-next-line react/no-array-index-key -- a card's list never reorders and two replies may match
            <div key={`${question.id}:${index}`}>
              <button
                type="button"
                aria-pressed={isSelected}
                disabled={disabled || isResponding}
                onClick={() => {
                  handleOptionSelection(question.id, optionValue);
                }}
                className={className}
              >
                {content}
              </button>
              {option.preview ? (
                <ChatMarkdown
                  text={option.preview}
                  cwd={cwd}
                  threadRef={threadRef}
                  lineBreaks
                  className="ps-9 pe-2 pb-1.5 text-xs text-foreground/70 sm:ps-8"
                />
              ) : null}
            </div>
          );
        })}
      </div>
    );
  };

  const filledIndex = Math.max(
    0,
    activeQuestion.options.findIndex((option) => option.recommended === true),
  );
  const buttonsHaveDetails = activeQuestion.options.some(
    (option) => option.description !== option.label,
  );
  const safety = askCard === "confirm" ? activeQuestion.safety : undefined;
  const confirmLocked = safety?.tryThis !== undefined && !triedIt;
  const steps = askCard === "steps" ? (activeQuestion.steps ?? []) : undefined;
  // The composer stays the answer box, so text typed there goes with the steps card's answer.
  const stepsNote = edit ? `\n\n${edit}` : "";
  const command = askCard === "command" ? activeQuestion.command : undefined;
  const chipsRow =
    chips.length > 0 || choice ? (
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pb-1">
        {chips.map((chip, index) => (
          <Button
            // oxlint-disable-next-line react/no-array-index-key -- a card's list never reorders and two replies may match
            key={index}
            size="xs"
            variant="outline"
            disabled={responseDisabled}
            onClick={() => respond(chip.reply)}
          >
            {chip.label}
          </Button>
        ))}
        {choice ? (
          <span className="ms-auto flex items-center gap-1.5">
            {shownQuestions.length === 1 && !activeQuestion.multiSelect ? (
              <Button
                size="xs"
                variant="ghost-muted"
                disabled={responseDisabled}
                onClick={() => onPickMany(activeQuestion.id, !pickMany)}
              >
                {pickMany ? gt`Pick just one` : gt`Pick more than one`}
              </Button>
            ) : null}
            <Button
              size="xs"
              disabled={
                responseDisabled ||
                choiceAnswers === null ||
                Object.keys(choiceAnswers).length === 0
              }
              onClick={() => {
                if (choiceAnswers) onRespond(prompt.requestId, choiceAnswers);
              }}
            >
              {gt({ context: "verb, sends the message" })`Send`}
            </Button>
          </span>
        ) : null}
      </div>
    ) : null;

  return (
    <Collapsible
      dir={promptDirection}
      open={!isCollapsed}
      data-pending-user-input-options={shortcutOptionCount > 0 ? shortcutOptionCount : undefined}
      onOpenChange={(open) => {
        setCollapsedQuestionId(open ? null : activeQuestion.id);
      }}
    >
      <CollapsibleTrigger
        render={<ComposerBanner.Row render={<button type="button" />} />}
        title={
          isCollapsed
            ? gt`Show the question and its options`
            : gt`Hide the question and its options`
        }
        data-pending-user-input-toggle={isCollapsed ? "collapsed" : "expanded"}
        className="px-4 py-1.5"
      >
        <ComposerBanner.Content>
          <span
            className={cn(
              "min-w-0 text-muted-foreground",
              isCollapsed ? "max-w-1/2 truncate" : "wrap-anywhere",
            )}
            dir={textDirection(activeQuestion.header)}
          >
            {activeQuestion.header}
          </span>
          {isCollapsed ? (
            <>
              <ComposerBanner.Separator />
              <span
                className={cn("min-w-0 flex-1 truncate text-secondary-label", questionTextAlign)}
                dir={markdownProseDirection(title)}
              >
                {title}
              </span>
            </>
          ) : null}
        </ComposerBanner.Content>
        <ComposerBanner.Actions className="gap-0">
          {steps ? (
            <ComposerBanner.Count>
              {gt`${{ done: doneSteps.size }} of ${{ of: steps.length }} done`}
            </ComposerBanner.Count>
          ) : prompt.progress ? (
            <ComposerBanner.Count>
              {gt`Q${{ at: prompt.progress.at }} of ${{ of: prompt.progress.of }}`}
            </ComposerBanner.Count>
          ) : prompt.questions.length > 1 && !choice ? (
            <ComposerBanner.Count>
              {questionIndex + 1}/{prompt.questions.length}
            </ComposerBanner.Count>
          ) : null}
          <ComposerBanner.ToggleIcon expanded={!isCollapsed} />
          {prompt.dismissible ? (
            <ComposerBanner.Dismiss
              render={<span role="button" tabIndex={0} />}
              aria-label={gt`Dismiss question without answering`}
              title={gt`Dismiss question without answering`}
              disabled={isResponding}
              data-pending-user-input-dismiss
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onDismiss(prompt.requestId);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                onDismiss(prompt.requestId);
              }}
            />
          ) : null}
        </ComposerBanner.Actions>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        {/* A new question starts at the top, not at the previous question's scroll offset. */}
        <ComposerBanner.ScrollGroup key={activeQuestion.id}>
          {/* The options get their room first. A longer question shrinks to this height, at most half of the group, and scrolls; `basis-[content]` keeps a shorter one at its own. */}
          <div className="flex h-[min(5rem,20dvh)] shrink-999 basis-[content] flex-col">
            <ComposerBanner.Scroll className="flex flex-col">
              <ComposerBanner.Body className="ps-6 pe-4 wrap-anywhere sm:ps-5.5">
                <div id={questionTextId}>
                  <ChatMarkdown
                    text={title}
                    cwd={cwd}
                    threadRef={threadRef}
                    lineBreaks
                    className={cn(
                      "pt-0.5 text-foreground/85",
                      askCard !== undefined && "font-medium",
                      questionTextAlign,
                    )}
                  />
                </div>
                {activeQuestion.context ? (
                  <ChatMarkdown
                    text={activeQuestion.context}
                    cwd={cwd}
                    threadRef={threadRef}
                    className={cn("line-clamp-2 text-secondary-label", questionTextAlign)}
                  />
                ) : null}
              </ComposerBanner.Body>
            </ComposerBanner.Scroll>
          </div>
          <ComposerBanner.Scroll className="flex flex-col">
            <ComposerBanner.Body className="ps-6 pe-4 pb-1 wrap-anywhere sm:ps-5.5">
              {askCard === "buttons" ? (
                <div
                  className={cn("mt-2 flex gap-1.5", buttonsHaveDetails ? "flex-col" : "flex-wrap")}
                >
                  {activeQuestion.options.map((option, index) => (
                    <Button
                      // oxlint-disable-next-line react/no-array-index-key -- a card's list never reorders and two replies may match
                      key={index}
                      size={buttonsHaveDetails ? "multiline" : "sm"}
                      variant={index === filledIndex ? "default" : "outline"}
                      disabled={responseDisabled}
                      onClick={() => respond(option.value ?? option.label)}
                    >
                      {buttonsHaveDetails ? (
                        <span className="flex min-w-0 flex-1 flex-col items-start text-start">
                          <span>{option.label}</span>
                          <span className="text-xs font-normal opacity-80">
                            {[option.recommended ? gt`Recommended` : null, option.description]
                              .filter((part) => part !== null && part !== option.label)
                              .join(" · ")}
                          </span>
                        </span>
                      ) : (
                        option.label
                      )}
                    </Button>
                  ))}
                </div>
              ) : safety ? (
                <div className="mt-2 flex flex-col gap-1.5">
                  <dl className="grid gap-1.5">
                    {[
                      { term: gt`Done means`, detail: safety.done },
                      { term: gt`I checked`, detail: safety.checked },
                      { term: gt`Try this`, detail: safety.tryThis },
                      { term: gt`Cost`, detail: safety.cost },
                    ].map(({ term, detail }) =>
                      detail ? (
                        <div key={term} className="grid grid-cols-[5rem_1fr] gap-2">
                          <dt className="pt-0.5 font-semibold text-2xs text-muted-foreground uppercase tracking-wider">
                            {term}
                          </dt>
                          <dd>
                            <ChatMarkdown
                              text={detail}
                              cwd={cwd}
                              threadRef={threadRef}
                              className={cn("text-foreground/85", questionTextAlign)}
                            />
                          </dd>
                        </div>
                      ) : null,
                    )}
                  </dl>
                  {safety.tryThis !== undefined ? (
                    <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-2.5 py-2 font-medium text-sm">
                      <Checkbox
                        checked={triedIt}
                        disabled={responseDisabled}
                        onCheckedChange={setTriedIt}
                      />
                      {gt`I tried it`}
                    </label>
                  ) : null}
                  {safety.hold ? (
                    <>
                      <HoldToConfirmButton
                        disabled={responseDisabled || confirmLocked}
                        onHeld={() => respond(safety.confirm)}
                      >
                        {gt`Hold to ${{ confirm: safety.confirm }}`}
                      </HoldToConfirmButton>
                      <p className="text-center text-muted-foreground text-xs">
                        {gt`Press and hold for 1.5 seconds. A quick tap does nothing.`}
                      </p>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      disabled={responseDisabled || confirmLocked}
                      onClick={() => respond(safety.confirm)}
                    >
                      {safety.confirm.charAt(0).toUpperCase() + safety.confirm.slice(1)}
                    </Button>
                  )}
                  {activeQuestion.options.slice(0, 2).map((option, index) => (
                    <Button
                      // oxlint-disable-next-line react/no-array-index-key -- a card's list never reorders and two replies may match
                      key={index}
                      size="sm"
                      variant="outline"
                      disabled={responseDisabled}
                      onClick={() => respond(option.value ?? option.label)}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              ) : steps ? (
                <div className="mt-2 flex flex-col gap-1.5">
                  <ol className="grid gap-1.5">
                    {steps.map((step, index) => (
                      // oxlint-disable-next-line react/no-array-index-key -- a card's list never reorders and two steps may match
                      <li key={index} className="flex items-start gap-2">
                        <span className="flex h-5 shrink-0 items-center">
                          <Checkbox
                            aria-label={gt`Step ${{ n: index + 1 }} done`}
                            checked={doneSteps.has(index)}
                            onCheckedChange={(checked) =>
                              setDoneSteps((current) => {
                                const next = new Set(current);
                                if (checked) next.add(index);
                                else next.delete(index);
                                return next;
                              })
                            }
                          />
                        </span>
                        <div
                          className={cn(
                            "min-w-0 flex-1",
                            doneSteps.has(index) && "text-muted-foreground line-through",
                          )}
                        >
                          <ChatMarkdown
                            text={step.do}
                            cwd={cwd}
                            threadRef={threadRef}
                            className={questionTextAlign}
                          />
                          {step.see ? (
                            <ChatMarkdown
                              text={gt`You should see ${{ see: step.see }}.`}
                              cwd={cwd}
                              threadRef={threadRef}
                              className={cn("text-secondary-label text-xs", questionTextAlign)}
                            />
                          ) : null}
                        </div>
                        {step.url ? (
                          <Button
                            size="xs"
                            variant="outline"
                            render={<a href={step.url} target="_blank" rel="noopener noreferrer" />}
                          >
                            {gt({ context: "verb, opens a link" })`Open`}
                            <ExternalLinkIcon aria-hidden />
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                  <div className="flex gap-1.5 *:flex-1">
                    {onAttach ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={responseDisabled}
                        onClick={onAttach}
                      >
                        <PaperclipIcon aria-hidden />
                        {gt({ context: "button, attaches a screenshot" })`Screenshot`}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      disabled={responseDisabled}
                      onClick={() =>
                        onRespond(prompt.requestId, {
                          [activeQuestion.id]: STEPS_DONE_REPLY + stepsNote,
                        })
                      }
                    >
                      {gt`Done`}
                    </Button>
                  </div>
                  {wrongText === null ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={responseDisabled}
                      onClick={() => setWrongText("")}
                    >
                      {gt`Something looks wrong`}
                    </Button>
                  ) : (
                    <>
                      <Textarea
                        size="sm"
                        rows={2}
                        autoFocus
                        value={wrongText}
                        placeholder={gt`What do you see instead?`}
                        aria-label={gt`What do you see instead?`}
                        onChange={(event) => setWrongText(event.target.value)}
                      />
                      <Button
                        size="sm"
                        disabled={responseDisabled || wrongText.trim().length === 0}
                        onClick={() =>
                          onRespond(prompt.requestId, {
                            [activeQuestion.id]: STEPS_WRONG_REPLY + wrongText.trim() + stepsNote,
                          })
                        }
                      >
                        {gt({ context: "verb, sends the message" })`Send`}
                      </Button>
                    </>
                  )}
                </div>
              ) : command ? (
                <CommandCardActions
                  command={command}
                  requestId={prompt.requestId}
                  threadRef={threadRef}
                  disabled={responseDisabled}
                  onDismiss={onDismiss}
                >
                  {chipsRow}
                </CommandCardActions>
              ) : askCard === "text" ? (
                // The composer is the answer box, so the draft's buttons answer with its text.
                draft !== undefined ? (
                  <div className="mt-2 flex flex-col gap-1.5">
                    <Button
                      size="sm"
                      disabled={responseDisabled || (draftEdited && edit.length === 0)}
                      onClick={() =>
                        onRespond(prompt.requestId, {
                          [activeQuestion.id]: draftEdited
                            ? progress.customAnswer
                            : LOOKS_GOOD_REPLY,
                        })
                      }
                    >
                      {draftEdited ? gt`Send my edit` : gt`Looks good`}
                    </Button>
                    {draftEdited ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={responseDisabled}
                        onClick={() => onSetAnswer(activeQuestion.id, draft)}
                      >
                        {gt`Undo my edits`}
                      </Button>
                    ) : null}
                  </div>
                ) : null
              ) : (
                shownQuestions.map((question, partIndex) => (
                  <div key={question.id} className={partIndex > 0 ? "mt-2" : undefined}>
                    {shownQuestions.length > 1 ? (
                      <p
                        className={cn("pt-1 font-medium text-foreground/85", questionTextAlign)}
                        dir={markdownProseDirection(question.question)}
                      >
                        {partIndex + 1}. {question.question}
                      </p>
                    ) : null}
                    {renderOptions(question)}
                  </div>
                ))
              )}
              {command ? null : chipsRow}
            </ComposerBanner.Body>
          </ComposerBanner.Scroll>
        </ComposerBanner.ScrollGroup>
      </CollapsiblePanel>
    </Collapsible>
  );
});

/** Mounted only for a command card, so other cards never subscribe to the target chat. */
function CommandCardActions({
  command,
  requestId,
  threadRef,
  disabled,
  onDismiss,
  children,
}: {
  command: NonNullable<PendingUserInput["questions"][number]["command"]>;
  requestId: RuntimeRequestId;
  threadRef: ScopedThreadRef;
  disabled: boolean;
  onDismiss: PendingUserInputPanelProps["onDismiss"];
  /** The card's shortcuts, offered only while the target chat is there. */
  children: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const elsewhere = command.threadId !== undefined && command.threadId !== threadRef.threadId;
  const targetRef = scopeThreadRef(
    threadRef.environmentId,
    command.threadId === undefined ? threadRef.threadId : ThreadId.make(command.threadId),
  );
  const shell = useQuietThreadShell(targetRef);
  // As in ThreadRouteView: a chat the shell leaves out (a subagent child, an older settled chat)
  // is found by its own load, and only a settled snapshot can say a chat is not there.
  const detail = useEnvironmentThread(
    shell === null ? targetRef.environmentId : null,
    shell === null ? targetRef.threadId : null,
  );
  const live = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(targetRef.environmentId),
  );
  const renderState = resolveThreadRouteRenderState({
    bootstrapComplete: live,
    serverThreadExists: shell !== null,
    serverThreadDeleted: shell?.deletedAt != null,
    unlistedThreadDetail: detail,
    draftThreadExists: false,
  });
  // A cached shell can name a chat the live snapshot no longer has, so only a live one runs.
  const target =
    live && renderState === "ready"
      ? (shell ?? Option.getOrNull(Option.map(detail.data, (loaded) => loaded.thread)))
      : null;
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const dismissUserInput = useAtomCommand(threadEnvironment.dismissUserInput);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Once the command is sent only Dismiss remains, so a failed dismiss can't send it twice.
  const [sent, setSent] = useState(false);

  const dismissButton = (
    <Button size="sm" variant="outline" disabled={disabled} onClick={() => onDismiss(requestId)}>
      {gt`Dismiss`}
    </Button>
  );
  if (renderState === "missing" || renderState === "failed") {
    return (
      <div className="mt-2 flex flex-col gap-1.5">
        <p className="text-secondary-label text-sm">{gt`That chat isn't available`}</p>
        {dismissButton}
      </div>
    );
  }

  const run = async (thread: NonNullable<typeof target>) => {
    setSending(true);
    setError(null);
    const result = await runCommandCard({
      thread: { ...thread, environmentId: targetRef.environmentId },
      text: command.text,
      // One id per card: the server replays a repeated id, so the command never runs twice.
      // A send the server rejected stays rejected on retry; the user can open the chat instead.
      messageId: MessageId.make(`command-card:${threadRef.threadId}:${requestId}`),
      startTurn,
      // The asking chat's own ref: the shared ChatView may show another chat by the time it lands.
      dismiss: async () => {
        setSent(true);
        const dismissed = await dismissUserInput({
          environmentId: threadRef.environmentId,
          input: { threadId: threadRef.threadId, requestId },
        });
        if (dismissed._tag === "Failure") {
          setError(
            thrownErrorMessage(squashAtomCommandFailure(dismissed), m) ??
              m(msg("Failed to dismiss the question.")),
          );
        }
      },
    });
    setSending(false);
    if (result._tag === "Failure") {
      setError(
        thrownErrorMessage(squashAtomCommandFailure(result), m) ??
          m(msg("Failed to send the command.")),
      );
    }
  };

  return (
    <div className="mt-2 flex flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <code className="rounded-sm bg-muted px-1.5 py-0.5 font-mono">{command.text}</code>
        <span className="min-w-0 truncate text-secondary-label">
          {elsewhere
            ? target === null
              ? null
              : gt`in ${{ title: target.title }}`
            : gt`in this chat`}
        </span>
      </div>
      {error ? <p className="text-destructive-foreground text-xs">{error}</p> : null}
      {sent ? (
        dismissButton
      ) : (
        <>
          <Button
            size="sm"
            disabled={disabled || sending || target === null}
            onClick={() => {
              if (target !== null) void run(target);
            }}
          >
            <PlayIcon aria-hidden />
            {elsewhere ? gt`Run it there` : gt`Run it`}
          </Button>
          {elsewhere ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(targetRef),
                })
              }
            >
              {gt`Just open that chat`}
            </Button>
          ) : null}
          {target === null ? null : children}
        </>
      )}
    </div>
  );
}

// The fill runs only while pressed, so nothing animates on an idle card.
function HoldToConfirmButton({
  disabled,
  onHeld,
  children,
}: {
  disabled: boolean;
  onHeld: () => void;
  children: ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  const timerRef = useRef<number | null>(null);
  if (disabled && pressed) setPressed(false);

  // oxlint-disable-next-line chatandcode/no-unreasoned-state-sync -- clears a running hold timer when the button is disabled or unmounts
  useEffect(() => {
    const clearHold = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
    if (disabled) clearHold();
    return clearHold;
  }, [disabled]);

  const press = () => {
    if (disabled || timerRef.current !== null) return;
    setPressed(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setPressed(false);
      onHeld();
    }, HOLD_TO_CONFIRM_MS);
  };
  const release = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setPressed(false);
  };
  const isHoldKey = (key: string) => key === " " || key === "Enter";

  return (
    <Button
      size="sm"
      variant="destructive"
      disabled={disabled}
      onPointerDown={(event) => {
        if (event.button === 0) press();
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onBlur={release}
      // A touch long-press opens the context menu mid-hold.
      onContextMenu={(event) => {
        if (timerRef.current !== null) event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (!isHoldKey(event.key)) return;
        event.preventDefault();
        if (!event.repeat) press();
      }}
      onKeyUp={(event) => {
        if (isHoldKey(event.key)) release();
      }}
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 origin-left rounded-[inherit] bg-white/28",
          pressed ? "scale-x-100 transition-transform duration-1500 ease-linear" : "scale-x-0",
        )}
      />
      <span className="relative">{children}</span>
    </Button>
  );
}

interface QuietAskCardProps {
  prompt: PendingUserInput;
  disabled: boolean;
  onRespond: PendingUserInputPanelProps["onRespond"];
}

function quietReplies(question: PendingUserInput["questions"][number]) {
  return [
    ...question.options.map((option) => ({
      label: option.label,
      reply: option.value ?? option.label,
    })),
    ...(question.shortcuts ?? []).map((shortcut) => ({ label: shortcut, reply: shortcut })),
  ];
}

/**
 * A `later` ask card: a one-line bar above the composer that stays until it is used. Detached,
 * it stands apart from an open question card so its buttons don't read as that card's.
 */
export function AskLaterBar({
  prompt,
  disabled,
  onRespond,
  detached = false,
}: QuietAskCardProps & { detached?: boolean }) {
  const question = prompt.questions[0];
  if (!question) return null;
  const bar = (
    <ComposerBanner.Root variant="info" detached={detached} data-ask-later-bar="true">
      <ComposerBanner.Row layout="wrap-actions">
        <ComposerBanner.Icon>
          <ComposerBanner.Dot className="text-success" />
        </ComposerBanner.Icon>
        <ComposerBanner.Content>
          <span className="min-w-0 truncate font-medium text-foreground">
            {prompt.title ?? question.question}
          </span>
          {question.context ? (
            <>
              <ComposerBanner.Separator />
              <ChatMarkdown
                inline
                text={question.context}
                cwd={undefined}
                className="w-0 min-w-0 grow truncate text-muted-foreground [&_p]:inline"
              />
            </>
          ) : null}
        </ComposerBanner.Content>
        <ComposerBanner.Actions>
          {quietReplies(question).map((entry, index) => (
            <Button
              // oxlint-disable-next-line react/no-array-index-key -- a card's list never reorders and two replies may match
              key={index}
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() => onRespond(prompt.requestId, { [question.id]: entry.reply })}
            >
              {entry.label}
            </Button>
          ))}
        </ComposerBanner.Actions>
      </ComposerBanner.Row>
    </ComposerBanner.Root>
  );
  return detached ? (
    <div className="mb-2">{bar}</div>
  ) : (
    <ComposerBanner.Attachment>{bar}</ComposerBanner.Attachment>
  );
}

/** An `optional` ask card: small chips under the last message, gone once anything is sent. */
export function AskOptionalChips({ prompt, disabled, onRespond }: QuietAskCardProps) {
  const question = prompt.questions[0];
  if (!question) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-ask-optional-chips="true">
      <span className="line-clamp-2 text-muted-foreground text-xs">
        {prompt.title ?? question.question}
        {question.context ? (
          <>
            {" · "}
            <ChatMarkdown
              inline
              text={question.context}
              cwd={undefined}
              className="w-auto [&_p]:inline"
            />
          </>
        ) : null}
      </span>
      {quietReplies(question).map((entry, index) => (
        <Button
          // oxlint-disable-next-line react/no-array-index-key -- a card's list never reorders and two replies may match
          key={index}
          size="xs-pill"
          variant="outline"
          disabled={disabled}
          onClick={() => onRespond(prompt.requestId, { [question.id]: entry.reply })}
        >
          {entry.label}
        </Button>
      ))}
    </div>
  );
}

// Drawn with ui/radio-group's look instead of using its Radio: Radio only checks inside a
// RadioGroup, whose arrow keys select options and would trip the single-select auto-advance.
function OptionRadio({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border border-foreground/55 bg-background not-dark:bg-clip-padding sm:size-4 dark:bg-input/32",
        checked ? "shadow-none" : "shadow-xs/5",
      )}
    >
      {checked ? (
        <span className="-inset-px absolute flex items-center justify-center rounded-full bg-primary before:size-2 before:rounded-full before:bg-primary-foreground sm:before:size-1.5 forced-colors:bg-[Highlight]" />
      ) : null}
    </span>
  );
}

function isComposerEditorElement(target: EventTarget | null): boolean {
  return (
    isElementOfAnyWindow(target) &&
    !isInSideChatPane(target) &&
    target.closest('[data-testid="composer-editor"]') !== null
  );
}

function subscribeToDocumentFocus(doc: Document, onChange: () => void) {
  doc.addEventListener("focusin", onChange);
  doc.addEventListener("focusout", onChange);
  return () => {
    doc.removeEventListener("focusin", onChange);
    doc.removeEventListener("focusout", onChange);
  };
}

// Option+digit, plus Control+digit on macOS; the digit comes from event.code. Numpad is excluded
// (Alt+numpad enters character codes on Windows). On macOS, Option+digit that types printable
// ASCII (UK `#`, German `[`) keeps typing; AZERTY Alt+Digit1 reports `&` off macOS and still picks.
function answerBoxShortcutDigit(event: globalThis.KeyboardEvent): number {
  if (event.metaKey || event.shiftKey) return Number.NaN;
  const isMac = isMacPlatform(navigator.platform);
  const optionDigit = event.altKey && !event.ctrlKey;
  const controlDigit = event.ctrlKey && !event.altKey && isMac;
  if (!optionDigit && !controlDigit) return Number.NaN;
  if (optionDigit && isMac && /^[!-/:-~]$/.test(event.key)) return Number.NaN;
  const match = /^Digit([1-9])$/.exec(event.code);
  return match ? Number(match[1]) : Number.NaN;
}
