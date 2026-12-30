# Design mode

This eval checks whether the design note and project README guide Codex to work in the draft.
It uses the server's scaffold and contract helper in a fresh temporary project for each turn.
The build cases ask for a page, sample data and an original image. The control asks a question
about a finished page.

From `evals/`, run both arms with the same model.

```sh
pnpm design-mode --out runs/dm3-baseline --without-guidance
pnpm design-mode --out runs/dm3 --baseline runs/dm3-baseline/results.ndjson
```

The local Codex CLI must be logged in with ChatGPT. The run uses the CLI default model unless
you pass `--model <id>`. It ignores user configuration, removes both API key variables and stops
on login or execution failure. Three samples per case cost $0 in API charges and use 12 turns
of the local account's allowance per arm. Use `--case <id>` (repeatable) or `--samples <n>`
for a smaller run.

`results.ndjson` lists each sample's problems. `summary.md` records the CLI version, model,
cost and pass counts, with earlier results for that model if supplied. A majority must pass
each case. Without guidance, each build should fail and the question should still pass.

Add a sourced request to `cases.ts` with a slug as its ID. Use `build` to require all edits
inside the draft, an index page, a changed summary and no JSON files, parent references or
numbered version folders. Use `control` with a fixture page to require an unchanged project.
