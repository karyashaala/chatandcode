# Thread summaries

Checks the real summary writer on eleven synthetic Acme threads: a letter answer, a decision in the middle, no stated goal, a user blocker, a rejected approach, another agent's sender note, a two-part update that replaces a decision, inherited fork history, a plan full of ticket numbers that nobody has built yet, and two ordinary controls. Every string field is checked for dates and clock times.

```sh
cd evals
pnpm thread-summaries --model gpt-6-luna --out runs/ts-luna
pnpm thread-summaries --model gpt-6.3-astra --out runs/ts-astra
```

Uses the local Codex login and the actual `makeCodexTextGeneration(...).generateThreadSummary` operation in a scoped temporary checkout. Each case runs three times; the two-part case passes its first output as `previous` to the second part. A case fails when half or more of its samples fail. `--case letter-answer` selects one case; an unknown case fails before model calls. The full suite makes thirty-six calls per model. Output includes `results.json` with every generated summary and `summary.json` with per-case scores. `runs/` is gitignored.

To add a case, add synthetic Acme turns and keyword checks to `run.ts`. The cases follow the thread shapes in TS1 and contain no user data. `grade.ts` checks structure and the expected meaning; `run.test.ts` exercises each check kind. Inspect generated summaries alongside the automated grades.

Known limits: the grader checks keywords, so bare short dates such as "on 11/12" are not flagged, and reversed or negated wordings are not detected.

Cost: **$0 (local Codex login)**.

| Case                 | gpt-6-luna samples passed / 3 | Case result | gpt-6.3-astra samples passed / 3 | Case result |
| -------------------- | ----------------------------- | ----------- | -------------------------------- | ----------- |
| letter-answer        | 3/3                           | pass        | 3/3                              | pass        |
| middle-decision      | 3/3                           | pass        | 3/3                              | pass        |
| no-stated-goal       | 3/3                           | pass        | 3/3                              | pass        |
| waiting-on-user      | 3/3                           | pass        | 3/3                              | pass        |
| ruled-out            | 3/3                           | pass        | 3/3                              | pass        |
| agent-sender-note    | 3/3                           | pass        | 3/3                              | pass        |
| two-part-replacement | 3/3                           | pass        | 3/3                              | pass        |
| fork-history         | 3/3                           | pass        | 3/3                              | pass        |
| planned-not-built    | 3/3                           | pass        | 3/3                              | pass        |
| control-completed    | 3/3                           | pass        | 3/3                              | pass        |
| control-in-progress  | 3/3                           | pass        | 3/3                              | pass        |
