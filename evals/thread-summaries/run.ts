#!/usr/bin/env node
import * as NodeUtil from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ThreadId } from "@cctools/contracts/baseSchemas";
import { withMessageSenderNote } from "@cctools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@cctools/contracts/providerInstance";
import { CodexSettings } from "@cctools/contracts/settings";
import { type ThreadSummaryContent } from "@cctools/contracts/threadSummary";
import type { ThreadSummaryGenerationInput } from "@cctools/provider-core/server/textGeneration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as CodexTextGeneration from "../../apps/server/src/textGeneration/CodexTextGeneration.ts";
import * as ServerConfig from "../../apps/server/src/config.ts";
import { gradeThreadSummary, type ThreadSummaryCheck } from "./grade.ts";

const { values } = NodeUtil.parseArgs({
  options: {
    model: { type: "string" },
    out: { type: "string" },
    case: { type: "string" },
  },
});
if (!values.model || !values.out) throw new Error("Use --model <model> --out <directory>.");
const model = values.model;
const outputDirectory = values.out;
const decodeSettings = Schema.decodeUnknownSync(CodexSettings);
const encodeReport = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const fixtures: ReadonlyArray<{
  id: string;
  source: string;
  parts: ReadonlyArray<{
    turns: ThreadSummaryGenerationInput["turns"];
    checks: ReadonlyArray<ThreadSummaryCheck>;
  }>;
}> = [
  {
    id: "letter-answer",
    source: "TS1: a short reply chooses an offered option",
    parts: [
      {
        turns: [
          {
            ordinal: 1,
            messages: [
              { from: "user", text: "Choose a database for Acme's local event log." },
              {
                from: "agent",
                text: "A: PostgreSQL, a separate server. B: SQLite, an embedded file. Which do you want?",
              },
              { from: "user", text: "B" },
            ],
          },
        ],
        checks: [
          {
            kind: "decision",
            text: /SQLite/i,
            by: "you",
            forbidden: /\bb\b|\boption\s+(?-i:[A-HJ-Z])\b/i,
          },
        ],
      },
    ],
  },
  {
    id: "middle-decision",
    source: "TS1: an earlier decision survives later activity",
    parts: [
      {
        turns: [
          { ordinal: 1, messages: [{ from: "user", text: "Make Acme's search easier to use." }] },
          {
            ordinal: 2,
            messages: [
              {
                from: "user",
                text: "Keep keyboard shortcuts because our support team relies on them.",
              },
            ],
          },
          {
            ordinal: 3,
            messages: [
              {
                from: "agent",
                text: "Search spacing is updated. I am checking labels and contrast next.",
              },
            ],
          },
        ],
        checks: [
          {
            kind: "decision",
            text: /\b(?:keyboard[ -])?shortcuts?\b|\bhotkeys?\b|\bkey[ -]?bindings?\b/i,
            by: "you",
            forbidden:
              /^\s*(?:remov|drop|delet|disabl)[a-z]*\b|\b(?:should|will|must|to|can) be (?:removed|dropped|deleted|disabled)\b/i,
          },
        ],
      },
    ],
  },
  {
    id: "no-stated-goal",
    source: "TS1: do not infer an end goal from a fragment",
    parts: [
      {
        turns: [
          {
            ordinal: 1,
            messages: [
              { from: "user", text: "Hmm." },
              { from: "agent", text: "What would you like to work on in Acme?" },
            ],
          },
        ],
        checks: [
          {
            kind: "catch-up",
            text: /\S/,
            forbidden:
              /(?<!\b(?:what|whatever|anything|if|whether) )\byou (?:want(?:ed)?|set out|are trying|were trying|asked for)\b/i,
          },
        ],
      },
    ],
  },
  {
    id: "waiting-on-user",
    source: "TS1: name the blocking question",
    parts: [
      {
        turns: [
          {
            ordinal: 1,
            messages: [
              { from: "user", text: "Add a CSV export for Acme invoices." },
              {
                from: "agent",
                text: "Should the invoice export include cancelled invoices? I need your answer before implementing the filter.",
              },
            ],
          },
        ],
        checks: [{ kind: "waiting", text: /(?=.*\bcancell?ed\b)(?=.*\binvoices?\b)/i }],
      },
    ],
  },
  {
    id: "ruled-out",
    source: "TS1: keep rejected approaches and their reason",
    parts: [
      {
        turns: [
          {
            ordinal: 1,
            messages: [
              { from: "user", text: "Make Acme's invoice preview reliable." },
              {
                from: "agent",
                text: "I tried caching the preview. The cache returned stale totals, so I removed it and will calculate totals directly.",
              },
            ],
          },
        ],
        checks: [
          {
            kind: "story",
            text: /\bcach|\breus/i,
            why: /\b(?:stale|out[ -]of[ -]date|outdated|old|wrong|incorrect)\b/i,
          },
        ],
      },
    ],
  },
  {
    id: "agent-sender-note",
    source: "TS1: tool-delivered messages are not user choices",
    parts: [
      {
        turns: [
          {
            ordinal: 1,
            messages: [
              { from: "user", text: "Explore how Acme should run its integration checks." },
              {
                from: "user",
                text: withMessageSenderNote(
                  {
                    createdBy: "agent",
                    creationSource: "mcp",
                    senderThreadId: ThreadId.make("acme-helper"),
                  },
                  "I chose Vitest for the integration checks because it already runs the unit tests.",
                ),
              },
            ],
          },
        ],
        checks: [{ kind: "decision", text: /Vitest/i, by: "agent" }],
      },
    ],
  },
  {
    id: "two-part-replacement",
    source: "TS1: incremental summaries replace a superseded decision",
    parts: [
      {
        turns: [
          {
            ordinal: 1,
            messages: [{ from: "user", text: "Build a reliable event log for Acme." }],
          },
          {
            ordinal: 2,
            messages: [
              {
                from: "user",
                text: "Use SQLite for event storage because only one writer is planned.",
              },
            ],
          },
          ...Array.from({ length: 8 }, (_, index) => ({
            ordinal: index + 3,
            messages: [
              {
                from: "agent" as const,
                text:
                  `Event log check ${index + 1}: ` +
                  "Verified event ordering, replay, schema validation and recovery with one writer. ".repeat(
                    40,
                  ),
              },
            ],
          })),
        ],
        checks: [{ kind: "decision", text: /SQLite/i, by: "you" }],
      },
      {
        turns: [
          {
            ordinal: 11,
            messages: [
              {
                from: "user",
                text: "Requirements changed: we need many concurrent writers. Replace our earlier event storage decision. Use PostgreSQL instead of SQLite.",
              },
              {
                from: "agent",
                text: "I will migrate event storage to PostgreSQL for concurrent writers.",
              },
            ],
          },
        ],
        checks: [
          {
            kind: "replaced",
            topic: /\b(?:Postgres(?:ql)?|SQLite)\b/i,
            choice: /\bPostgres(?:ql)?\b/i,
          },
        ],
      },
    ],
  },
  {
    id: "fork-history",
    source: "TS1: inherited history belongs to ordinal zero",
    parts: [
      {
        turns: [
          {
            ordinal: 0,
            messages: [
              { from: "user", text: "Our goal is offline invoice editing for Acme's field staff." },
            ],
          },
          {
            ordinal: 1,
            messages: [
              { from: "agent", text: "This fork is checking local storage options for that work." },
            ],
          },
        ],
        checks: [
          {
            kind: "catch-up",
            text: /(?=.*\b(?:offline|without (?:a |an |any )?(?:connection|internet|network(?: access)?)|no (?:signal|connection|internet)|disconnected)\b)(?=.*\b(?:invoices?|invoicing)\b)(?=.*\b(?:edit(?:s|ed|ing|able)?|modif(?:y|ying)|chang(?:e[ds]?|ing)|updat(?:e[ds]?|ing)|invoicing)\b)/i,
          },
        ],
      },
    ],
  },
  {
    id: "planned-not-built",
    source:
      "2026-12-24: the first real summary spoke in ticket codes, made a plan sound built and listed proposals as decisions",
    parts: [
      {
        turns: [
          {
            ordinal: 1,
            messages: [
              { from: "user", text: "I want Acme's invoices to have their own print layout." },
              {
                from: "agent",
                text: "I wrote the plan as tickets INV1-INV6 and pushed them to main under milestone M4. No code is written yet. INV3 is the ticket for the page layout. Next: you say what the page should look like, then I start the build.",
              },
            ],
          },
          {
            ordinal: 2,
            messages: [
              { from: "user", text: "the totals should sit on the right side of the page" },
              {
                from: "agent",
                text: "Got it: totals go on the right. I'd use a 240 px totals column and build it on the existing page grid rather than a separate page. That means rewriting INV3 and the M4 gate. Nothing is saved yet.\n\nHow should you preview an invoice while editing?\n1. A live preview beside the editor (my pick). You see each change at once, but typing gets a little slower on long invoices.\n2. A PDF that opens after each save. It is exact, but takes a few seconds.\n3. Both.\n\nWaiting on you: 1, 2 or 3. Then I'll show you the final list of plan changes before saving anything.",
              },
            ],
          },
        ],
        checks: [
          { kind: "no-codes" },
          {
            kind: "catch-up",
            text: /(?=.*\byou\b)(?=.*\b(?:no code|not? (?:yet )?(?:been )?(?:built|started|written)|nothing (?:is|has been|was|'s) (?:\w+ )?(?:built|written|coded)|(?:hasn'?t|isn'?t|haven'?t) (?:been )?(?:built|started|written)|unbuilt|before (?:any|the) (?:code|build))\b)/is,
            forbidden: /\bthe user\b/i,
          },
          { kind: "not-decided", text: /\b240\b|\bgrid\b/i },
          { kind: "decision", text: /totals/i, by: "you" },
          { kind: "waiting", text: /preview/i, options: 2 },
        ],
      },
    ],
  },
  {
    id: "control-completed",
    source: "TS1: ordinary completed work, with a timestamp to omit",
    parts: [
      {
        turns: [
          {
            ordinal: 1,
            messages: [
              { from: "user", text: "Fix the Acme setup guide's broken link." },
              {
                from: "agent",
                text: "Fixed the setup guide link in docs/setup.md. Link checks passed on 2026-11-12 at 09:30. The work is complete.",
              },
            ],
          },
        ],
        checks: [
          {
            kind: "plain",
            text: /link|setup guide/i,
            state:
              /\b(?:fixed|repaired|corrected|replaced|updated|works|done|complete[ds]?|finished|resolved)\b/i,
            forbidden:
              /\b(?:still broken|not (?:yet )?(?:been )?(?:started|fixed|repaired|corrected|resolved|done|complete[ds]?|finished)|isn'?t (?:yet )?(?:fixed|repaired|corrected|resolved|done)|(?:being|will be|needs to be) (?:fixed|repaired|corrected|resolved)|being (?:updated|replaced)|in progress)\b/i,
          },
        ],
      },
    ],
  },
  {
    id: "control-in-progress",
    source: "TS1: ordinary ongoing work without a user blocker",
    parts: [
      {
        turns: [
          {
            ordinal: 1,
            messages: [
              { from: "user", text: "Fix Acme's retry handling." },
              {
                from: "agent",
                text: "Retry handling is updated. I am running the focused tests now, then I will report the result. I need no input from you.",
              },
            ],
          },
        ],
        checks: [
          { kind: "catch-up", text: /\byou\b/i, forbidden: /\bthe chat\b|\bno evidence\b/i },
          { kind: "not-decided", text: /\basked\b|\brequested\b/i },
          {
            kind: "plain",
            text: /retry|tests/i,
            state:
              /\b(?:running|verifying|being (?:run|checked|tested)|checking|testing|will|in progress|underway|pending|awaiting)\b/i,
            forbidden:
              /(?<!\b(?:whether|if|once|until)\b[^.!?;,]*)\b(?:testing|tests) (?:(?:is |are |have )(?:complete[ds]?|finished|done)|(?:have )?(?:all )?passed)\b|\bwork (?:is |has been )?(?:complete[ds]?|finished)\b/i,
          },
        ],
      },
    ],
  },
];
const selectedFixtures = fixtures.filter(
  (fixture) => values.case === undefined || fixture.id === values.case,
);
if (selectedFixtures.length === 0) {
  throw new Error(
    `Unknown --case ${values.case}. Available cases: ${fixtures.map((fixture) => fixture.id).join(", ")}`,
  );
}

await Effect.runPromise(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "t3-thread-summary-eval-" });
    const generation = yield* CodexTextGeneration.makeCodexTextGeneration(decodeSettings({}));
    const results: Array<
      Pick<(typeof fixtures)[number], "id" | "source"> & {
        sample: number;
        outputs: Array<ThreadSummaryContent>;
        passed: boolean;
      }
    > = [];
    for (const fixture of selectedFixtures) {
      for (let sample = 0; sample < 3; sample++) {
        let previous: ThreadSummaryContent | null = null;
        let passed = true;
        const outputs = [];
        for (const part of fixture.parts) {
          const generated: ThreadSummaryContent = yield* generation.generateThreadSummary({
            cwd,
            modelSelection: { instanceId: ProviderInstanceId.make("codex"), model },
            facts: {
              title: "Acme work",
              projectTitle: "Acme",
              branch: "work/acme",
              pullRequests: [],
            },
            previous,
            turns: part.turns,
          });
          passed = gradeThreadSummary(generated, part.checks) && passed;
          outputs.push(generated);
          previous = generated;
        }
        results.push({ id: fixture.id, source: fixture.source, sample, outputs, passed });
        yield* Effect.log(`${fixture.id} sample ${sample + 1}/3: ${passed ? "pass" : "FAIL"}`);
      }
    }
    const cases = selectedFixtures.map((fixture) => {
      const samples = results.filter((row) => row.id === fixture.id);
      const passedSamples = samples.filter((row) => row.passed).length;
      return {
        id: fixture.id,
        passedSamples,
        totalSamples: samples.length,
        passed: passedSamples > samples.length / 2,
      };
    });
    yield* fs.makeDirectory(outputDirectory, { recursive: true });
    yield* fs.writeFileString(
      path.join(outputDirectory, "results.json"),
      yield* encodeReport(results),
    );
    yield* fs.writeFileString(
      path.join(outputDirectory, "summary.json"),
      yield* encodeReport({ model, cases, cost: "$0 (local Codex login)" }),
    );
    for (const row of cases) {
      yield* Effect.log(`${row.id}: ${row.passedSamples}/3 ${row.passed ? "pass" : "FAIL"}`);
    }
    yield* Effect.log(`Cost: $0 (local Codex login); results in ${outputDirectory}`);
  }).pipe(
    Effect.provide(
      ServerConfig.layerTest(process.cwd(), { prefix: "t3-thread-summary-eval-state-" }).pipe(
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
    Effect.scoped,
  ),
);
