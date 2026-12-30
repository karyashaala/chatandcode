import type { AgentFeedbackMode } from "@cctools/contracts/settings";
import type { V2AdditionalContextEntry } from "effect-codex-app-server/schema";
import { buildRuntimeInstructions } from "@cctools/provider-core/server/runtimeInstructions";

import {
  CHATANDCODE_BROWSER_TOOL_INSTRUCTIONS,
  CHATANDCODE_CODE_DEVICE_TOOL_INSTRUCTIONS,
  chatAndCodeOrchestrationSections,
} from "@cctools/provider-core/server/orchestrationInstructions";

/** Codex silently truncates additionalContext values over 1,000 tokens, counted as UTF-8 bytes / 4. */
export const CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES = 4_000;

export interface ChatAndCodeToolAvailability {
  readonly browser: boolean;
  readonly device: boolean;
  readonly nativeSubagents?: boolean;
  /** The managed `cua-driver` MCP server is attached to this turn. */
  readonly computerUse?: boolean;
  /** The browser `chrome-devtools` drives, when browser tabs are attached. */
  readonly browserTabs?: string;
  readonly homeWidgets?: boolean;
}

const normalizeAvailability = (
  availability: boolean | ChatAndCodeToolAvailability,
): ChatAndCodeToolAvailability =>
  typeof availability === "boolean" ? { browser: availability, device: false } : availability;

/** Instructions for unavailable tools would steer the model away from its remaining automation. */
const toolInstructions = (tools: ChatAndCodeToolAvailability): string =>
  [
    tools.browser ? CHATANDCODE_BROWSER_TOOL_INSTRUCTIONS : "",
    tools.device ? CHATANDCODE_CODE_DEVICE_TOOL_INSTRUCTIONS : "",
  ]
    .filter(Boolean)
    .join("\n\n");

export interface CodexRuntimeInfo {
  readonly agentFeedback?: AgentFeedbackMode;
  readonly model: string;
  readonly modelName?: string | undefined;
  readonly reasoningEffort?: string | undefined;
}

/** Keep this outside collaboration mode; model-catalog mode text overrides client developer_instructions. */
export function buildCodexAdditionalContext(
  runtime: CodexRuntimeInfo,
  toolsAvailable: boolean | ChatAndCodeToolAvailability = true,
): Record<string, V2AdditionalContextEntry> {
  const availability = normalizeAvailability(toolsAvailable);
  const tools = toolInstructions(availability);
  // Split values to fit per-entry caps; number keys because Codex emits them in key order.
  return {
    ...Object.fromEntries(
      chatAndCodeOrchestrationSections(availability.nativeSubagents, {
        themeRouting: true,
        widgetRouting: availability.homeWidgets === true,
      }).map((section, index) => [
        `t3_code_orchestration_${String(index + 1).padStart(2, "0")}`,
        { kind: "application" as const, value: section },
      ]),
    ),
    t3_code_runtime: {
      kind: "application",
      value: buildRuntimeInstructions({
        harness: "Codex",
        ...runtime,
        computerUse: typeof toolsAvailable !== "boolean" && toolsAvailable.computerUse === true,
        browserTabs: typeof toolsAvailable === "boolean" ? undefined : toolsAvailable.browserTabs,
      }),
    },
    ...(tools ? { t3_code_tools: { kind: "application", value: tools } } : {}),
  };
}
