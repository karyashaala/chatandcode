import { describe, expect, it } from "vite-plus/test";

import { ProviderInstanceId } from "@cctools/contracts/providerInstance";
import { buildPrContentPrompt, buildThreadSummaryPrompt } from "./textGenerationPrompts.ts";
import { normalizeCliError } from "./textGenerationUtils.ts";

describe("normalizeCliError", () => {
  it("does not expose CLI failure details in the public error message", () => {
    const result = normalizeCliError(
      "codex",
      "generateCommitMessage",
      new Error("request failed with access_token=secret-token"),
      "Failed to generate a commit message",
    );

    expect(result.detail).toBe("Failed to generate a commit message");
    expect(result.message).not.toContain("secret-token");
  });
});

it("places summary context inside data tags with ordinals and both ends of long messages", () => {
  const { prompt } = buildThreadSummaryPrompt({
    cwd: "/home/user/acme",
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "summary-model" },
    facts: { title: "Acme work", projectTitle: "Acme", branch: null, pullRequests: [] },
    previous: null,
    turns: [
      { ordinal: 0, messages: [{ from: "user", text: "Inherited goal" }] },
      {
        ordinal: 9,
        messages: [
          {
            from: "agent",
            text: "a".repeat(3_000) + "MIDDLE".repeat(666) + "xxxx" + "z".repeat(3_000),
          },
        ],
      },
    ],
  });
  expect(prompt).toContain(
    '<facts>{"title":"Acme work","projectTitle":"Acme","branch":null,"pullRequests":[]}</facts>',
  );
  expect(prompt).toContain("<previous>null</previous>");
  expect(prompt).toContain('<chat>\nTurn 0:\n{"from":"user","text":"Inherited goal"}\nTurn 9:');
  expect(prompt).toContain(
    `{"from":"agent","text":"${"a".repeat(3_000)}\\n[Content truncated]\\n${"z".repeat(3_000)}"}\n</chat>`,
  );
  expect(prompt).not.toContain("MIDDLE");
});

describe("buildPrContentPrompt", () => {
  const change = {
    baseBranch: "main",
    headBranch: "feature/subtract",
    commitSummary: "Add subtract helper",
    diffSummary: "math.ts | 4 ++++",
    diffPatch: "+export function subtract(a: number, b: number) {",
  };
  const requiredHeadings =
    "body must be markdown and include headings '## Summary' and '## Testing'";

  it("lets custom instructions replace the default body format", () => {
    const { prompt } = buildPrContentPrompt({
      ...change,
      policy: {
        kind: "custom",
        inferRepositoryConventions: false,
        changeRequestInstructions:
          "Always leave the PR/MR description completely empty. Do not include headings, summaries, testing notes, or attribution.",
      },
    });
    expect(prompt).toContain("Always leave the PR/MR description completely empty.");
    expect(prompt).not.toContain(requiredHeadings);
  });
});
