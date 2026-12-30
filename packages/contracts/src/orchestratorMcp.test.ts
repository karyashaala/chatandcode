import { expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { OrchestratorMcpAskUserInput } from "./orchestratorMcp.ts";

const decode = Schema.decodeUnknownSync(OrchestratorMcpAskUserInput);
const options = [{ label: "Web", recommended: true }, { label: "Desktop" }];
const choice = { type: "choice", title: "Where should I try it?", options };

it.each([
  choice,
  { type: "buttons", title: "Stop the app?", when: "later", options: [{ label: "Stop" }] },
  {
    type: "confirm",
    title: "Publish the release?",
    done: "The release is public.",
    checked: "The build passed.",
    confirm: "Publish",
  },
  { type: "steps", title: "Sign in", steps: [{ do: "Open Settings", see: "Your account" }] },
  { type: "text", title: "What should the note say?", draft: "Ready to review" },
  { type: "command", title: "Update the plan?", command: "/plan amend" },
])("decodes a $type card", (card) => {
  expect(decode(card)).toEqual(card);
});

it.each([
  {
    ...choice,
    parts: [
      { title: "First?", options },
      { title: "Second?", options },
    ],
  },
  {
    ...choice,
    options: [
      { label: "A", recommended: true },
      { label: "B", recommended: true },
    ],
  },
  { type: "buttons", title: "Pick one", options: ["A", "B", "C", "D"].map((label) => ({ label })) },
  { ...choice, when: "later" },
])("refuses invalid card %j", (card) => {
  expect(() => decode(card)).toThrow();
});
