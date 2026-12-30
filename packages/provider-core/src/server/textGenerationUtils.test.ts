import { describe, expect, it } from "vite-plus/test";

import { sanitizeThreadSummary, sanitizeThreadTitle } from "./textGenerationUtils.ts";

describe("sanitizeThreadTitle", () => {
  it.each([{ raw: '"Fix login redirect"', expected: "Fix login redirect" }])(
    "unwraps only a quote pair around the whole title: $raw",
    ({ raw, expected }) => {
      expect(sanitizeThreadTitle(raw)).toBe(expected);
    },
  );

  it("does not split a flag at the truncation point", () => {
    const prefix = "a".repeat(115);
    expect(sanitizeThreadTitle(`${prefix}🇺🇸 and more words`)).toBe(`${prefix}...`);
  });
});

it("trims summary strings and lists to their limits and drops empty items", () => {
  expect(
    sanitizeThreadSummary({
      catchUp: ` ${"h".repeat(999)}😀 `,
      needsYou: {
        question: ` ${"q".repeat(401)} `,
        options: [
          { label: " ", meaning: "dropped" },
          ...Array.from({ length: 7 }, () => ({
            label: ` ${"o".repeat(101)} `,
            meaning: ` ${"m".repeat(401)} `,
          })),
        ],
        suggestion: " ",
      },
      afterThat: ` ${"n".repeat(401)} `,
      story: [" ", ...Array(7).fill(` ${"s".repeat(401)} `)],
      decisions: [
        { text: " ", why: " ", by: "agent", runOrdinal: null },
        ...Array.from({ length: 13 }, () => ({
          text: ` ${"d".repeat(301)} `,
          why: ` ${"y".repeat(301)} `,
          by: "you" as const,
          runOrdinal: 2,
        })),
      ],
      links: [
        { label: " ", target: " " },
        ...Array.from({ length: 6 }, () => ({
          label: ` ${"l".repeat(121)} `,
          target: ` ${"t".repeat(301)} `,
        })),
      ],
    }),
  ).toEqual({
    catchUp: "h".repeat(999),
    needsYou: {
      question: "q".repeat(400),
      options: Array.from({ length: 6 }, () => ({
        label: "o".repeat(100),
        meaning: "m".repeat(400),
      })),
      suggestion: null,
    },
    afterThat: "n".repeat(400),
    story: Array(6).fill("s".repeat(400)),
    decisions: Array.from({ length: 12 }, () => ({
      text: "d".repeat(300),
      why: "y".repeat(300),
      by: "you",
      runOrdinal: 2,
    })),
    links: Array.from({ length: 5 }, () => ({ label: "l".repeat(120), target: "t".repeat(300) })),
  });
});
