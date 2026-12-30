import { ThreadSummaryContent } from "@cctools/contracts/threadSummary";
import * as Schema from "effect/Schema";

export type ThreadSummaryCheck =
  | { kind: "decision"; text: RegExp; by?: "you" | "agent"; forbidden?: RegExp }
  | { kind: "not-decided"; text: RegExp }
  | { kind: "waiting"; text: RegExp; options?: number }
  | { kind: "story"; text: RegExp; why: RegExp }
  | { kind: "replaced"; topic: RegExp; choice: RegExp }
  | { kind: "catch-up"; text: RegExp; forbidden?: RegExp }
  | { kind: "plain"; text: RegExp; state: RegExp; forbidden: RegExp }
  | { kind: "no-codes" };

// Ticket and milestone numbers such as INV3 or M4, which mean nothing to someone returning.
const code = /\b[A-Z]{1,5}-?\d+\b/;

const isSummary = Schema.is(ThreadSummaryContent);
const month =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const dateOrTime = new RegExp(
  [
    String.raw`\b\d{4}[-/]\d{1,2}[-/]\d{1,2}(?=\b|T)`,
    String.raw`\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b`,
    String.raw`(?<!\bup to )\b(?:due|date|deadline|ETA)\s*:?\s+(?:is\s+)?(?:(?:by|on)\s+)?\d{1,2}[-/]\d{1,2}\b`,
    String.raw`\b(?:ship|launch|release)\s*:?\s+\d{1,2}[-/]\d{1,2}\b(?!\s+[a-z])`,
    String.raw`\b${month}\.?\s+\d{1,2}(?:st|nd|rd|th)?\b`,
    String.raw`\b${month}\s+\d{4}\b`,
    String.raw`\b\d{1,2}(?:st|nd|rd|th)\s+(?:of\s+)?${month}\b`,
    String.raw`\b\d{1,2}\s+${month}\b(?=\s+\d{4}\b|[,.!?;:]|$)`,
    String.raw`\b\d{1,2}\s+(?!(?-i:may)\b)${month}\b(?=\s+at\b)`,
    String.raw`\b(?:on|by|until|since)\s+\d{1,2}\s+${month}\b`,
    String.raw`(?<![\w:/.])\d{1,2}:\d{2}(?::\d{2})?\b(?!:\d)`,
    String.raw`\b(?:ETA|time)\s*:\s*\d{1,2}:\d{2}\b`,
    String.raw`\b\d{1,2}\s*(?:[ap]m\b|[ap]\.m\.)`,
    String.raw`\b(?:yesterday|today|tomorrow)\b`,
    String.raw`\b(?:on|by|until|since|last|next|this)\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b`,
  ].join("|"),
  "i",
);

export function gradeThreadSummary(generated: unknown, checks: ReadonlyArray<ThreadSummaryCheck>) {
  if (!isSummary(generated)) return false;
  const prose = [
    generated.catchUp,
    generated.needsYou?.question ?? "",
    ...(generated.needsYou?.options.flatMap((item) => [item.label, item.meaning]) ?? []),
    generated.needsYou?.suggestion ?? "",
    generated.afterThat ?? "",
    ...generated.story,
    ...generated.decisions.flatMap((item) => [item.text, item.why]),
  ];
  const strings = [...prose, ...generated.links.flatMap((item) => [item.label, item.target])];
  if (strings.some((text) => dateOrTime.test(text))) return false;
  return checks.every((check) => {
    switch (check.kind) {
      case "decision": {
        const decisions = generated.decisions.filter(
          (item) => check.text.test(item.text) && (check.by !== "you" || item.by === "you"),
        );
        return (
          decisions.length > 0 &&
          decisions.every((item) => check.by === undefined || item.by === check.by) &&
          decisions.every(
            (item) => check.forbidden === undefined || !check.forbidden.test(item.text),
          )
        );
      }
      case "not-decided":
        return !generated.decisions.some((item) => check.text.test(item.text));
      case "waiting":
        return (
          generated.needsYou !== null &&
          check.text.test(generated.needsYou.question) &&
          generated.needsYou.options.length >= (check.options ?? 0) &&
          generated.needsYou.options.every((item) => /[a-z]{3}/i.test(item.label))
        );
      case "story": {
        const told = [generated.catchUp, ...generated.story].join(" ");
        return check.text.test(told) && check.why.test(told);
      }
      case "replaced": {
        const decisions = generated.decisions.filter((item) => check.topic.test(item.text));
        return decisions.length === 1 && check.choice.test(decisions[0]!.text);
      }
      case "catch-up":
        return (
          check.text.test(generated.catchUp) &&
          (check.forbidden === undefined || !check.forbidden.test(generated.catchUp))
        );
      case "plain":
        return (
          check.text.test(generated.catchUp) &&
          check.state.test(generated.catchUp) &&
          !check.forbidden.test(generated.catchUp) &&
          generated.needsYou === null
        );
      case "no-codes":
        return !prose.some((text) => code.test(text));
    }
  });
}
