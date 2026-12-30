import { graphemePrefix } from "@cctools/shared/graphemes";

import { TextGenerationError } from "@cctools/contracts/git";
import type { ThreadSummaryContent } from "@cctools/contracts/threadSummary";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const isTextGenerationError = Schema.is(TextGenerationError);
const decodeJsonThreadTitle = Schema.decodeOption(
  Schema.fromJsonString(Schema.Struct({ title: Schema.String })),
);

export function toJsonSchemaObject(schema: Schema.Top): unknown {
  const document = Schema.toJsonSchemaDocument(Schema.toType(schema), {
    onExcessProperty: "error",
  });
  if (document.definitions && Object.keys(document.definitions).length > 0) {
    return { ...document.schema, $defs: document.definitions };
  }
  return document.schema;
}

export function limitSection(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  // Half an emoji serializes to a lone surrogate escape, which provider JSON parsers reject.
  const last = value.charCodeAt(maxChars - 1);
  const truncated = value.slice(0, last >= 0xd800 && last <= 0xdbff ? maxChars - 1 : maxChars);
  return `${truncated}\n\n[truncated]`;
}

export function sanitizeCommitSubject(raw: string): string {
  const singleLine = raw.trim().split(/\r?\n/g)[0]?.trim() ?? "";
  const withoutTrailingPeriod = singleLine.replace(/[.]+$/g, "").trim();
  if (withoutTrailingPeriod.length === 0) {
    return "Update project files";
  }

  if (withoutTrailingPeriod.length <= 72) {
    return withoutTrailingPeriod;
  }
  return graphemePrefix(withoutTrailingPeriod, 72).trimEnd() || "Update project files";
}

export function sanitizePrTitle(raw: string): string {
  const singleLine = raw.trim().split(/\r?\n/g)[0]?.trim() ?? "";
  if (singleLine.length > 0) {
    return singleLine;
  }
  return "Update project changes";
}

const MAX_THREAD_TITLE_CHARS = 120;

export function sanitizeThreadTitle(raw: string): string {
  // Unwrap a JSON-formatted title before truncation can cut off the closing brace.
  const decoded = decodeJsonThreadTitle(raw);
  const title = Option.isSome(decoded) ? decoded.value.title : raw;
  const normalized = title
    .trim()
    .split(/\r?\n/g)[0]
    ?.trim()
    .replace(/^(['"`])((?:(?!\1).)*)\1$/, "$2")
    .trim()
    .replace(/\s+/g, " ");

  if (!normalized || normalized.trim().length === 0) {
    return "New thread";
  }

  if (normalized.length <= MAX_THREAD_TITLE_CHARS) {
    return normalized;
  }

  return `${graphemePrefix(normalized, MAX_THREAD_TITLE_CHARS - 3).trimEnd()}...`;
}

export function sanitizeThreadSummary(content: ThreadSummaryContent): ThreadSummaryContent {
  const cut = (text: string, limit: number) => {
    const trimmed = text.trim();
    const previous = trimmed.charCodeAt(limit - 1);
    const next = trimmed.charCodeAt(limit);
    const end =
      previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff
        ? limit - 1
        : limit;
    return trimmed.slice(0, end).trimEnd();
  };
  const nullable = (text: string | null, limit: number) =>
    text === null ? null : cut(text, limit) || null;
  const question = cut(content.needsYou?.question ?? "", 400);
  return {
    catchUp: cut(content.catchUp, 1_000),
    needsYou:
      content.needsYou === null || question.length === 0
        ? null
        : {
            question,
            options: content.needsYou.options
              .map((item) => ({ label: cut(item.label, 100), meaning: cut(item.meaning, 400) }))
              .filter((item) => item.label.length > 0)
              .slice(0, 6),
            suggestion: nullable(content.needsYou.suggestion, 400),
          },
    afterThat: nullable(content.afterThat, 400),
    story: content.story
      .map((text) => cut(text, 400))
      .filter(Boolean)
      .slice(0, 6),
    decisions: content.decisions
      .map((item) => ({ ...item, text: cut(item.text, 300), why: cut(item.why, 300) }))
      .filter((item) => item.text.length > 0)
      .slice(0, 12),
    links: content.links
      .map((item) => ({ label: cut(item.label, 120), target: cut(item.target, 300) }))
      .filter((item) => item.label.length > 0 && item.target.length > 0)
      .slice(0, 5),
  };
}

function cliLabel(cliName: string): string {
  const capitalized = cliName.charAt(0).toUpperCase() + cliName.slice(1);
  return `${capitalized} CLI (\`${cliName}\`)`;
}

export function normalizeCliError(
  cliName: string,
  operation: string,
  error: unknown,
  fallback: string,
): TextGenerationError {
  if (isTextGenerationError(error)) {
    return error;
  }

  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    if (
      error.message.includes(`Command not found: ${cliName}`) ||
      lower.includes(`spawn ${cliName}`) ||
      lower.includes("enoent")
    ) {
      return new TextGenerationError({
        operation,
        detail: `${cliLabel(cliName)} is required but not available on PATH.`,
        cause: error,
      });
    }
    return new TextGenerationError({
      operation,
      detail: fallback,
      cause: error,
    });
  }

  return new TextGenerationError({
    operation,
    detail: fallback,
    cause: error,
  });
}
