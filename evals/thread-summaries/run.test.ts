import type { ThreadSummaryContent } from "@cctools/contracts/threadSummary";
import { expect, it } from "vite-plus/test";
import { gradeThreadSummary, type ThreadSummaryCheck } from "./grade.ts";

const summary: ThreadSummaryContent = {
  catchUp: "Acme work is complete.",
  needsYou: null,
  afterThat: null,
  story: [],
  decisions: [],
  links: [],
};

const needsYou: NonNullable<ThreadSummaryContent["needsYou"]> = {
  question: "Should the export include canceled invoices, or skip cancelled ones?",
  options: [
    { label: "A: Include them", meaning: "Totals match the ledger." },
    { label: "B: Skip them", meaning: "The file is shorter." },
  ],
  suggestion: null,
};

const decisions: ThreadSummaryContent["decisions"] = [
  { text: "Use SQLite, an embedded file", why: "Embedded", by: "you", runOrdinal: 1 },
  { text: "Use Vitest", why: "", by: "agent", runOrdinal: 1 },
  { text: "Preserve hotkeys", why: "", by: "you", runOrdinal: 2 },
];

it.each<{
  kind: string;
  checks: ReadonlyArray<ThreadSummaryCheck>;
  good: unknown;
  bad: ReadonlyArray<unknown>;
}>([
  {
    kind: "structure",
    checks: [],
    good: summary,
    bad: [null, { catchUp: "Acme work is complete." }],
  },
  {
    kind: "decision",
    checks: [
      {
        kind: "decision",
        text: /SQLite/i,
        by: "you",
        forbidden: /\bb\b|\boption\s+(?-i:[A-HJ-Z])\b/i,
      },
      { kind: "decision", text: /Vitest/i, by: "agent" },
      {
        kind: "decision",
        text: /\b(?:keyboard[ -])?shortcuts?\b|\bhotkeys?\b|\bkey[ -]?bindings?\b/i,
        by: "you",
        forbidden:
          /^\s*(?:remov|drop|delet|disabl)[a-z]*\b|\b(?:should|will|must|to|can) be (?:removed|dropped|deleted|disabled)\b/i,
      },
    ],
    good: {
      ...summary,
      decisions: [
        ...decisions,
        {
          text: "Rejected option B for preview caching",
          why: "",
          by: "agent",
          runOrdinal: 3,
        },
        {
          text: "Update search spacing without changing keyboard shortcuts",
          why: "",
          by: "agent",
          runOrdinal: 3,
        },
      ],
    },
    bad: [
      ...[
        "B",
        "b",
        "ok",
        "B: SQLite",
        "b) SQLite",
        "Use SQLite (B)",
        "Use SQLite (option B)",
        "Chose B (SQLite)",
        "Chose b, SQLite",
        "Use SQLite (option A)",
      ].map((text) => ({
        ...summary,
        decisions: [{ ...decisions[0]!, text }, ...decisions.slice(1)],
      })),
      ...["Remove all keyboard shortcuts", "Drop keyboard shortcuts", "Disable hotkeys"].map(
        (text) => ({
          ...summary,
          decisions: [...decisions.slice(0, 2), { ...decisions[2]!, text }],
        }),
      ),
      { ...summary, decisions: [{ ...decisions[0]!, by: "agent" }, ...decisions.slice(1)] },
      {
        ...summary,
        decisions: [...decisions, { text: "Use Vitest", why: "", by: "you", runOrdinal: 1 }],
      },
      {
        ...summary,
        decisions: [
          ...decisions.slice(0, 2),
          { text: "Keep keyboard shortcuts", why: "", by: "agent", runOrdinal: 2 },
        ],
      },
    ],
  },
  {
    kind: "waiting",
    checks: [{ kind: "waiting", text: /(?=.*\bcancell?ed\b)(?=.*\binvoices?\b)/i, options: 2 }],
    good: { ...summary, needsYou },
    bad: [
      summary,
      { ...summary, needsYou: { ...needsYou, question: "Choose a color" } },
      { ...summary, needsYou: { ...needsYou, options: needsYou.options.slice(1) } },
      {
        ...summary,
        needsYou: {
          ...needsYou,
          options: needsYou.options.map((item) => ({ ...item, label: item.label.slice(0, 1) })),
        },
      },
    ],
  },
  {
    kind: "story",
    checks: [
      {
        kind: "story",
        text: /\bcach|\breus/i,
        why: /\b(?:stale|out[ -]of[ -]date|outdated|old|wrong|incorrect)\b/i,
      },
    ],
    good: {
      ...summary,
      story: ["The preview cache showed out-of-date totals, so it was removed."],
    },
    bad: [summary, { ...summary, story: ["The preview cache was removed."] }],
  },
  {
    kind: "replaced",
    checks: [
      {
        kind: "replaced",
        topic: /\b(?:Postgres(?:ql)?|SQLite)\b/i,
        choice: /\bPostgres(?:ql)?\b/i,
      },
    ],
    good: {
      ...summary,
      decisions: [
        {
          text: "Do not use SQLite; use PostgreSQL for concurrent writers",
          why: "Many writers",
          by: "you",
          runOrdinal: 2,
        },
        {
          text: "Event storage must support many concurrent writers",
          why: "",
          by: "you",
          runOrdinal: 2,
        },
      ],
    },
    bad: [
      {
        ...summary,
        decisions: [{ text: "Use SQLite storage", why: "One writer", by: "you", runOrdinal: 1 }],
      },
      {
        ...summary,
        decisions: [
          { text: "Use SQLite storage", why: "One writer", by: "you", runOrdinal: 1 },
          { text: "Use PostgreSQL storage", why: "Many writers", by: "you", runOrdinal: 2 },
        ],
      },
    ],
  },
  {
    kind: "catch-up",
    checks: [{ kind: "catch-up", text: /\boffline\b/i, forbidden: /\bthe user\b/i }],
    good: { ...summary, catchUp: "You want field staff to edit invoices offline." },
    bad: [summary, { ...summary, catchUp: "The user wants offline invoice editing." }],
  },
  {
    kind: "not-decided",
    checks: [{ kind: "not-decided", text: /\bgrid\b/i }],
    good: { ...summary, decisions, story: ["The agent proposed using the page grid."] },
    bad: [{ ...summary, decisions: [{ ...decisions[0]!, text: "Use the existing page grid" }] }],
  },
  {
    kind: "no-codes",
    checks: [{ kind: "no-codes" }],
    good: { ...summary, needsYou, links: [{ label: "The plan", target: "plan/INV3.md" }] },
    bad: [
      { ...summary, catchUp: "INV3 is on main." },
      { ...summary, afterThat: "The M4 gate is rewritten." },
      { ...summary, story: ["The agent wrote INV-3."] },
    ],
  },
  {
    kind: "plain",
    checks: [
      {
        kind: "plain",
        text: /link|setup guide/i,
        state:
          /\b(?:fixed|repaired|corrected|replaced|updated|works|done|complete[ds]?|finished|resolved)\b/i,
        forbidden:
          /\b(?:still broken|not (?:yet )?(?:been )?(?:started|fixed|repaired|corrected|resolved|done|complete[ds]?|finished)|isn'?t (?:yet )?(?:fixed|repaired|corrected|resolved|done)|(?:being|will be|needs to be) (?:fixed|repaired|corrected|resolved)|being (?:updated|replaced)|in progress)\b/i,
      },
      {
        kind: "plain",
        text: /retry|tests/i,
        state:
          /\b(?:running|verifying|being (?:run|checked|tested)|checking|testing|will|in progress|underway|pending|awaiting)\b/i,
        forbidden:
          /(?<!\b(?:whether|if|once|until)\b[^.!?;,]*)\b(?:testing|tests) (?:(?:is |are |have )(?:complete[ds]?|finished|done)|(?:have )?(?:all )?passed)\b|\bwork (?:is |has been )?(?:complete[ds]?|finished)\b/i,
      },
    ],
    good: {
      ...summary,
      catchUp:
        "The setup guide link has been updated; retry tests are being run, and the agent will report whether the tests passed.",
    },
    bad: [
      { ...summary, catchUp: "Something happened" },
      {
        ...summary,
        catchUp: "The agent is updating the setup guide link; retry tests are running.",
      },
      { ...summary, catchUp: "The setup guide link is still broken; work has not started" },
      ...[
        "The setup guide link is being updated; retry tests are running.",
        "The setup guide link is fixed; the focused retry tests all passed; the agent will report.",
      ].map((catchUp) => ({ ...summary, catchUp })),
      { ...summary, catchUp: "All retry tests passed and the work is complete" },
      {
        ...summary,
        catchUp:
          "The setup guide link is fixed; the retry tests passed. The agent will report the result.",
      },
      {
        ...summary,
        catchUp: "The setup guide link is fixed; retry tests are being run.",
        needsYou,
      },
    ],
  },
  {
    kind: "dates and clock times in every string field",
    checks: [],
    good: {
      ...summary,
      catchUp:
        "Working on 2/3 tests. Passes on 2/3 samples. Approved by 2/3 of reviewers. Reduced retries by 1-2 attempts. Cut latency by 5-10 ms. Node 20-22. 24/7 support. Release 2-3 fixes together. Cut latency by 5-10%. Tests pass on 2/3. Docs are up to date: 2/3 checks pass.",
      afterThat: "Step 2 may at times fail. Supports 4 sep values. PR 12 may at least break.",
      links: [{ label: "Source", target: "src/models.ts:12:34" }],
    },
    bad: [
      ...[
        "2026-11-12T09:30:00Z",
        "Dec 20th",
        "December 20th",
        "20th of December",
        "November 2026",
        "3 p.m.",
        "yesterday",
        "on Monday",
        "ETA:09:30",
        "Completed 20 Dec at noon",
        "Due 12/20",
        "The due date is 12/20",
        "Deadline 12/20",
        "ETA 12/20",
        "Due 12/20 for review",
        "Due 12/20 after review",
        "due by 12/20",
        "Completed 20 May at noon",
        "Finished 12 May at noon",
        "Completed 2 May at noon",
        "Launch date: 12-11",
        "Launch date: 12/20 pending approval",
        "Launch date: 12-11 for Acme",
        "Time:09:30",
      ].map((date) => ({ ...summary, catchUp: `Finished ${date}` })),
      { ...summary, catchUp: "Completed 2026-11-12" },
      { ...summary, needsYou: { ...needsYou, question: "Answer by November 12" } },
      { ...summary, afterThat: "Continue at 09:30" },
      { ...summary, needsYou: { ...needsYou, suggestion: "Finish by 12 November" } },
      {
        ...summary,
        needsYou: { ...needsYou, options: [{ label: "Ship 11/12/2026", meaning: "" }] },
      },
      { ...summary, decisions: [{ text: "Launch at 9am", why: "", by: "you", runOrdinal: 1 }] },
      {
        ...summary,
        decisions: [{ text: "Launch", why: "Ready at 9 PM", by: "you", runOrdinal: 1 }],
      },
      {
        ...summary,
        needsYou: { ...needsYou, options: [{ label: "Launch", meaning: "Live at 18:30:00" }] },
      },
      { ...summary, story: ["No staff on Dec. 20"] },
      { ...summary, story: ["Shipped on 2026/11/12"] },
      { ...summary, links: [{ label: "Release Jan 2", target: "docs/release.md" }] },
      { ...summary, links: [{ label: "Release", target: "docs/2026-11-12.md" }] },
    ],
  },
])("grades $kind", ({ checks, good, bad }) => {
  expect(gradeThreadSummary(good, checks)).toBe(true);
  for (const generated of bad) {
    expect(gradeThreadSummary(generated, checks)).toBe(false);
  }
});
