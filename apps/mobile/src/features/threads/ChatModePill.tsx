import type { MenuAction } from "@react-native-menu/menu";
import type { RuntimeMode } from "@cctools/contracts";
import { useGT, useMessages } from "gt-react-native";
import { useMemo } from "react";

import { ComposerInlineControl } from "../../components/ComposerToolbar";
import { Menu } from "../../components/ui/Menu";
import { chatRuntimeModeChoices, RUNTIME_MODE_CHOICES } from "./thread-settings-options";

/** A new chat's mode menu: Chat or Work, and in Work the Access it runs with. */
export function ChatModePill(props: {
  readonly mode: "chat" | "work";
  readonly runtimeMode: RuntimeMode;
  readonly disabled: boolean;
  readonly onModeChange: (mode: "chat" | "work") => void;
  readonly onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const chatLabel = gt("Chat", { $context: "chat mode, search only" });
  const workLabel = gt("Work", { $context: "chat mode, all tools" });
  const pillLabel = props.mode === "work" ? workLabel : chatLabel;
  const actions = useMemo<MenuAction[]>(
    () => [
      {
        id: "chat",
        title: chatLabel,
        subtitle: gt("Search only"),
        state: props.mode === "chat" ? "on" : "off",
        attributes: { disabled: props.disabled },
      },
      {
        id: "work",
        title: workLabel,
        subtitle: gt("All tools on your Mac"),
        state: props.mode === "work" ? "on" : "off",
        attributes: { disabled: props.disabled },
      },
      ...(props.mode === "work"
        ? [
            {
              id: "access",
              title: gt("Access · {mode}", {
                mode: m(
                  RUNTIME_MODE_CHOICES.find((choice) => choice.mode === props.runtimeMode)?.label ??
                    props.runtimeMode,
                ),
                $context: "menu item: permission level of a Work chat",
              }),
              attributes: { disabled: props.disabled },
              subactions: chatRuntimeModeChoices.map((choice): MenuAction => ({
                id: choice.mode,
                title: m(choice.label),
                subtitle: m(choice.description),
                state: choice.mode === props.runtimeMode ? "on" : "off",
                attributes: { disabled: props.disabled },
              })),
            },
          ]
        : []),
    ],
    [chatLabel, gt, m, props.disabled, props.mode, props.runtimeMode, workLabel],
  );
  return (
    <Menu
      title={gt("Mode")}
      actions={actions}
      onPressAction={({ nativeEvent }) => {
        if (props.disabled) return;
        if (nativeEvent.event === "chat" || nativeEvent.event === "work") {
          props.onModeChange(nativeEvent.event);
          return;
        }
        const choice = chatRuntimeModeChoices.find(
          (candidate) => candidate.mode === nativeEvent.event,
        );
        if (props.mode === "work" && choice) props.onRuntimeModeChange(choice.mode);
      }}
    >
      <ComposerInlineControl
        accessibilityLabel={gt("Mode: {mode}", { mode: pillLabel })}
        disabled={props.disabled}
        label={pillLabel}
      />
    </Menu>
  );
}
