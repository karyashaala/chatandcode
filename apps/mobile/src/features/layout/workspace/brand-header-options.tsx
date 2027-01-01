import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { mSource, msg } from "gt-react-native";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";

import { brandTitleOffset, CompactBrandTitle } from "../../../components/CompactBrandTitle";
import { Wordmark } from "../../../components/Wordmark";
import { WorkspaceConnectionTitle } from "../../home/WorkspaceConnectionTitle";
import type { MessageResolver } from "../../../i18n/messages";

function renderCompactBrandTitle() {
  return <CompactBrandTitle allowFontScaling={Platform.OS === "ios"} />;
}

export function getCompactBrandHeaderOptions(
  fallbackTitleStyle?: NativeStackNavigationOptions["headerTitleStyle"],
  resolve: MessageResolver = mSource,
): NativeStackNavigationOptions {
  return {
    headerTitle: renderCompactBrandTitle,
    headerTitleStyle: fallbackTitleStyle,
    title: resolve(msg({ context: "screen title, list of chat threads" })`Threads`),
    unstable_headerLeftItems: undefined,
  };
}

export function getConnectionAwareBrandHeaderOptions(opts: {
  readonly headerWidth: number;
  readonly trailingItemCount?: number;
  readonly onOpenEnvironments: () => void;
  readonly fallbackTitleStyle?: NativeStackNavigationOptions["headerTitleStyle"];
  readonly resolve?: MessageResolver;
  /** Home's Chat / Code tabs; the brand steps down to its mark beside them, as in the workspace title. */
  readonly tabs?: ReactNode;
}): NativeStackNavigationOptions {
  const maxWidth = Math.max(0, opts.headerWidth - 64 - 44 * (opts.trailingItemCount ?? 1));

  return {
    ...getCompactBrandHeaderOptions(opts.fallbackTitleStyle, opts.resolve),
    headerTitle: () =>
      opts.tabs ? (
        <View className="flex-row items-center gap-3" style={{ width: maxWidth, minHeight: 32 }}>
          <View className="min-w-0 shrink">
            <WorkspaceConnectionTitle
              brand={<Wordmark colorClassName="accent-icon" height={15} />}
              grow
              onPress={opts.onOpenEnvironments}
            />
          </View>
          {opts.tabs}
        </View>
      ) : (
        <WorkspaceConnectionTitle
          brand={<CompactBrandTitle />}
          maxWidth={maxWidth}
          onPress={opts.onOpenEnvironments}
          statusOffset={brandTitleOffset()}
        />
      ),
  };
}
