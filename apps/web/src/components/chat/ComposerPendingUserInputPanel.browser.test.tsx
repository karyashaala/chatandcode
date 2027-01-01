import { EnvironmentId, RuntimeRequestId, ThreadId } from "@cctools/contracts/baseSchemas";
import type { ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { act, fakeTimers, render } from "../../../test/render";
import type { PendingUserInputDraftAnswer } from "@cctools/client-runtime/state/pending-user-input";
import type { PendingUserInput } from "../../session-logic";
import type { ChatComposerHandle } from "./ChatComposer";
import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";
import { useChatShortcuts } from "./useChatShortcuts";

const threadRef = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("thread") };

const prompt: PendingUserInput = {
  requestId: RuntimeRequestId.make("question-shortcuts"),
  createdAt: "2026-10-31T00:00:00.000Z",
  dismissible: false,
  responseCapability: "live",
  questions: [
    {
      id: "question",
      header: "Rollout",
      question: "How should this ship?",
      options: [{ label: "Incremental", description: "One module at a time" }],
      multiSelect: true,
    },
  ],
};

function panel(onToggleOption: (questionId: string, optionValue: string) => boolean) {
  return (
    <ComposerPendingUserInputPanel
      pendingUserInputs={[prompt]}
      cwd={undefined}
      threadRef={threadRef}
      respondingRequestIds={[]}
      answers={{}}
      questionIndex={0}
      onToggleOption={onToggleOption}
      onAdvance={vi.fn()}
      onDismiss={vi.fn()}
      onRespond={vi.fn()}
      onPickMany={vi.fn()}
      onSetAnswer={vi.fn()}
    />
  );
}

it.each<{ focus: string; control: ReactNode; toggles: boolean }>([
  { focus: "a page button", control: <button type="button" aria-label="Focused" />, toggles: true },
  {
    focus: "a dialog",
    control: (
      <div role="dialog">
        <button type="button" aria-label="Focused" />
      </div>
    ),
    toggles: false,
  },
])(
  "digit shortcut with focus in $focus toggles an option: $toggles",
  async ({ control, toggles }) => {
    const onToggleOption = vi.fn(() => true);
    await using screen = await render(
      <>
        {control}
        {panel(onToggleOption)}
      </>,
    );
    await expect.element(screen.getByText("Incremental")).toBeVisible();
    screen.getByLabelText("Focused").element().focus();

    await userEvent.keyboard("1");

    expect(onToggleOption.mock.calls).toEqual(toggles ? [["question", "Incremental"]] : []);
  },
);

it("picks an option with Alt+1 from the answer box while keeping bare digits typing", async () => {
  const onToggleOption = vi.fn(() => true);
  await using screen = await render(
    <>
      <button type="button" aria-label="Outside" />
      <div contentEditable data-testid="composer-editor" role="textbox" aria-label="Answer" />
      {panel(onToggleOption)}
    </>,
  );
  const optionButton = screen.getByRole("button", { name: /Incremental/ });
  await expect.element(optionButton.getByText(/^1$/)).toBeVisible();

  screen.getByLabelText("Answer").element().focus();
  await expect.element(optionButton.getByText(/^(?:⌥|Alt\+)1$/)).toBeVisible();

  await userEvent.keyboard("{Alt>}1{/Alt}");
  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(screen.getByLabelText("Answer").element().textContent).toBe("");

  await userEvent.keyboard("{Meta>}1{/Meta}{Alt>}{Shift>}1{/Shift}{/Alt}1");
  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(screen.getByLabelText("Answer").element().textContent).toBe("1");

  screen.getByLabelText("Outside").element().focus();
  await expect.element(optionButton.getByText(/^1$/)).toBeVisible();
});

it("ignores option shortcuts while the prompt stash drawer is open", async () => {
  const onToggleOption = vi.fn(() => true);
  const view = (drawerOpen: boolean) => (
    <>
      <button type="button" aria-label="Trigger" />
      <div contentEditable data-testid="composer-editor" role="textbox" aria-label="Answer" />
      {drawerOpen ? <div data-composer-stash-drawer="true" /> : null}
      {panel(onToggleOption)}
    </>
  );
  await using screen = await render(view(true));
  await expect.element(screen.getByText("Incremental")).toBeVisible();
  const pressShortcuts = async () => {
    screen.getByLabelText("Trigger").element().focus();
    await userEvent.keyboard("1");
    screen.getByLabelText("Answer").element().focus();
    await userEvent.keyboard("{Alt>}1{/Alt}");
  };

  await pressShortcuts();
  expect(onToggleOption).not.toHaveBeenCalled();

  await screen.rerender(view(false));
  await pressShortcuts();
  expect(onToggleOption).toHaveBeenCalledTimes(2);
});

it.each<{ focus: string; html: string; nested?: boolean; typed: string; toggles: boolean }>([
  {
    focus: "a file editor",
    html: '<div data-focus contenteditable="true"></div>',
    typed: "1",
    toggles: false,
  },
])(
  "digit shortcut with focus in $focus inside a shadow root toggles an option: $toggles",
  async ({ html, nested, typed, toggles }) => {
    const onToggleOption = vi.fn(() => true);
    await using screen = await render(
      <>
        <div data-testid="shadow-host" />
        {panel(onToggleOption)}
      </>,
    );
    await expect.element(screen.getByText("Incremental")).toBeVisible();
    let root = screen.getByTestId("shadow-host").element().attachShadow({ mode: "open" });
    if (nested)
      root = root.appendChild(document.createElement("div")).attachShadow({ mode: "open" });
    root.innerHTML = html;
    const focused = root.querySelector<HTMLElement>("[data-focus]")!;
    focused.focus();

    await userEvent.keyboard("1");

    expect(onToggleOption.mock.calls).toEqual(toggles ? [["question", "Incremental"]] : []);
    expect("value" in focused ? focused.value : focused.textContent).toBe(typed);
  },
);

function PanelWithChatShortcuts({
  composerKeys,
  onToggleOption,
}: {
  composerKeys: string[];
  onToggleOption: (questionId: string, optionValue: string) => boolean;
}) {
  useChatShortcuts({
    enabled: true,
    keybindings: [],
    scriptKeybindings: [],
    getShortcutContext: () => ({
      terminalFocus: false,
      terminalOpen: false,
      previewFocus: false,
      previewOpen: false,
      isWeb: true,
      isDesktop: false,
      modelPickerOpen: false,
    }),
    threadFindActive: false,
    composerRef: {
      current: {
        insertTextAtEnd: (key: string) => {
          composerKeys.push(key);
          return true;
        },
      } as Partial<ChatComposerHandle> as ChatComposerHandle,
    },
    branchToolbarRef: { current: null },
    closeThreadFind: () => {},
    commands: {},
    fallback: () => undefined,
  });
  return (
    <>
      <div tabIndex={0} aria-label="Timeline">
        Timeline
      </div>
      {panel(onToggleOption)}
    </>
  );
}

it("lets active option digits answer the question before type-to-focus types into the composer", async () => {
  const composerKeys: string[] = [];
  const onToggleOption = vi.fn(() => true);
  await using screen = await render(
    <PanelWithChatShortcuts composerKeys={composerKeys} onToggleOption={onToggleOption} />,
  );
  await expect.element(screen.getByText("Incremental")).toBeVisible();

  await userEvent.click(screen.getByLabelText("Timeline"));
  await userEvent.keyboard("12a");

  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(composerKeys).toEqual(["2", "a"]);

  await userEvent.click(screen.getByTitle("Hide the question and its options"));
  await userEvent.click(screen.getByLabelText("Timeline"));
  await userEvent.keyboard("1");

  expect(onToggleOption.mock.calls).toEqual([["question", "Incremental"]]);
  expect(composerKeys).toEqual(["2", "a", "1"]);
});

function askPanel(
  ask: PendingUserInput,
  answers: Record<string, PendingUserInputDraftAnswer>,
  onRespond: (requestId: string, answers: Record<string, unknown>) => void,
) {
  return (
    <ComposerPendingUserInputPanel
      pendingUserInputs={[ask]}
      cwd={undefined}
      threadRef={threadRef}
      respondingRequestIds={[]}
      answers={answers}
      questionIndex={0}
      onToggleOption={vi.fn(() => true)}
      onAdvance={vi.fn()}
      onDismiss={vi.fn()}
      onRespond={onRespond}
      onPickMany={vi.fn()}
      onSetAnswer={vi.fn()}
    />
  );
}

const option = (label: string, value = label) => ({ label, description: label, value });

it("sends a buttons card's reply at once when its button is tapped", async () => {
  const onRespond = vi.fn();
  await using screen = await render(
    askPanel(
      {
        ...prompt,
        requestId: RuntimeRequestId.make("ask-buttons"),
        when: "now",
        title: "Want me to fix the tab bug?",
        questions: [
          {
            id: "ask",
            header: "Tab bug",
            question: "Want me to fix the tab bug?",
            card: "buttons",
            options: [option("Yes, fix it", "Yes, fix the tab bug"), option("Not now")],
            multiSelect: false,
          },
        ],
      },
      {},
      onRespond,
    ),
  );

  await userEvent.click(screen.getByRole("button", { name: "Yes, fix it" }));

  expect(onRespond.mock.calls).toEqual([
    ["ask-buttons", { ask: "Yes, fix the tab bug" }, { setAnswerAside: true }],
  ]);
});

it("sends a choice card's picked parts together and skips an empty part", async () => {
  const onRespond = vi.fn();
  const part = (id: string, question: string, labels: string[]) => ({
    id,
    header: "Weekly gardener",
    question,
    card: "choice" as const,
    options: labels.map((label) => option(label)),
    multiSelect: id === "part-2",
    required: false,
  });
  await using screen = await render(
    askPanel(
      {
        ...prompt,
        requestId: RuntimeRequestId.make("ask-parts"),
        when: "now",
        title: "Three things from this week's check",
        questions: [
          part("part-1", "Workshop CI is off until Jan 1. What now?", ["Wait for Jan 1"]),
          part("part-2", "Fixes are ready. Which should I apply?", ["apply", "apply memory"]),
          part("part-3", "Archive last week's report?", ["Archive it", "Keep it"]),
        ],
      },
      {
        "part-1": { selectedOptionValues: ["Wait for Jan 1"] },
        "part-3": { selectedOptionValues: ["Keep it"] },
      },
      onRespond,
    ),
  );
  await expect.element(screen.getByText("2. Fixes are ready. Which should I apply?")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Send" }));

  expect(onRespond.mock.calls).toEqual([
    ["ask-parts", { "part-1": "Wait for Jan 1", "part-3": "Keep it" }],
  ]);
});

const confirmAsk = (
  requestId: string,
  safety: NonNullable<PendingUserInput["questions"][number]["safety"]>,
): PendingUserInput => ({
  ...prompt,
  requestId: RuntimeRequestId.make(requestId),
  when: "now",
  questions: [
    {
      id: "ask",
      header: "Publish",
      question: "Publish the Dock fix?",
      card: "confirm",
      safety,
      options: [],
      multiSelect: false,
    },
  ],
});

it("keeps a confirm card's button locked until I tried it is ticked, then sends the confirm words", async () => {
  const onRespond = vi.fn();
  await using screen = await render(
    askPanel(
      confirmAsk("ask-confirm", {
        done: "The fix is public.",
        checked: "Checks pass.",
        tryThis: "Open any web page.",
        confirm: "ship it",
      }),
      {},
      onRespond,
    ),
  );
  const confirmButton = screen.getByRole("button", { name: "Ship it" });

  await expect.element(confirmButton).toBeDisabled();
  confirmButton.element().dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onRespond).not.toHaveBeenCalled();

  // Keys, not clicks: on the test page the card's header row covers its lower rows.
  screen.getByRole("checkbox", { name: "I tried it" }).element().focus();
  await userEvent.keyboard(" ");
  await expect.element(confirmButton).toBeEnabled();
  confirmButton.element().focus();
  await userEvent.keyboard("{Enter}");

  expect(onRespond.mock.calls).toEqual([
    ["ask-confirm", { ask: "ship it" }, { setAnswerAside: true }],
  ]);
});

it("sends a held confirm only after 1.5 seconds of press", async () => {
  const onRespond = vi.fn();
  await using screen = await render(
    askPanel(
      confirmAsk("ask-hold", {
        done: "The entries are deleted.",
        checked: "Only ChatAndCode is named.",
        confirm: "run the reset",
        hold: true,
      }),
      {},
      onRespond,
    ),
  );
  const holdButton = screen.getByRole("button", { name: "Hold to run the reset" }).element();
  using _timers = fakeTimers();

  await act(() => {
    holdButton.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  });
  await act(() => vi.advanceTimersByTime(1499));
  expect(onRespond).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTime(1));

  expect(onRespond.mock.calls).toEqual([
    ["ask-hold", { ask: "run the reset" }, { setAnswerAside: true }],
  ]);
});

it("answers a text card's draft with looks good, and an edited draft with the edit", async () => {
  const onRespond = vi.fn();
  const draft = "I can see in one step whether a change is public.";
  const ask: PendingUserInput = {
    ...prompt,
    requestId: RuntimeRequestId.make("ask-draft"),
    when: "now",
    questions: [
      {
        id: "ask",
        header: "Draft end goal",
        question: "Does this end goal sound right?",
        card: "text",
        initialAnswer: draft,
        options: [],
        multiSelect: false,
      },
    ],
  };
  await using screen = await render(askPanel(ask, { ask: { customAnswer: draft } }, onRespond));

  await userEvent.click(screen.getByRole("button", { name: "Looks good" }));
  await screen.rerender(
    askPanel(ask, { ask: { customAnswer: `${draft} And what is left.` } }, onRespond),
  );
  await userEvent.click(screen.getByRole("button", { name: "Send my edit" }));

  expect(onRespond.mock.calls).toEqual([
    ["ask-draft", { ask: "looks good" }],
    ["ask-draft", { ask: `${draft} And what is left.` }],
  ]);
});

it("answers a steps card's Done with its screenshot kept for the answer", async () => {
  const onRespond = vi.fn();
  await using screen = await render(
    askPanel(
      {
        ...prompt,
        requestId: RuntimeRequestId.make("ask-steps"),
        when: "now",
        questions: [
          {
            id: "ask",
            header: "Upstream merge",
            question: "Merge PR #54 on GitHub",
            card: "steps",
            steps: [
              { do: "Open PR #54 on GitHub.", url: "https://github.com/example/app/pull/54" },
              { do: "Click **Merge pull request**.", see: "a purple **Merged** badge" },
            ],
            options: [],
            multiSelect: false,
          },
        ],
      },
      { ask: { attachmentCount: 1 } },
      onRespond,
    ),
  );

  await userEvent.click(screen.getByRole("button", { name: "Done", exact: true }));

  // No set-aside option, so the attached screenshot goes with "Done".
  expect(onRespond.mock.calls).toEqual([["ask-steps", { ask: "Done" }]]);
});

it("shows the next question from the top after the previous one was scrolled", async () => {
  const tallQuestion = (index: number) => ({
    id: `tall-${index}`,
    header: `Topic ${index + 1}`,
    question: `Question ${index + 1} text`,
    options: Array.from({ length: 12 }, (_, option) => ({
      label: `Option ${index + 1}.${option + 1}`,
      description: "A description long enough to make the card taller than its scroll area.",
    })),
    multiSelect: false,
  });
  const tallPrompt: PendingUserInput = { ...prompt, questions: [tallQuestion(0), tallQuestion(1)] };
  const tallPanel = (questionIndex: number) => (
    <div style={{ height: 400 }}>
      <ComposerPendingUserInputPanel
        pendingUserInputs={[tallPrompt]}
        cwd={undefined}
        threadRef={threadRef}
        respondingRequestIds={[]}
        answers={{}}
        questionIndex={questionIndex}
        onToggleOption={vi.fn(() => true)}
        onAdvance={vi.fn()}
        onRespond={vi.fn()}
        onPickMany={vi.fn()}
        onSetAnswer={vi.fn()}
        onDismiss={vi.fn()}
      />
    </div>
  );
  await using screen = await render(tallPanel(0));
  await expect.element(screen.getByText("Question 1 text")).toBeVisible();
  const optionsViewport = () =>
    screen.getByRole("group").element().closest<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
  const viewport = optionsViewport();
  expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight);
  viewport.scrollTop = viewport.scrollHeight;
  expect(viewport.scrollTop).toBeGreaterThan(0);

  await screen.rerender(tallPanel(1));
  await expect.element(screen.getByText("Question 2 text")).toBeInTheDocument();

  expect(optionsViewport().scrollTop).toBe(0);
});
