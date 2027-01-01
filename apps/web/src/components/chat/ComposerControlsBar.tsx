import { useLayoutEffect } from "react";
import { type StoreApi, useStore } from "zustand";
import type { ChatComposerProps } from "./ChatComposer";
import type { PromptUltrathink } from "./TraitsPicker";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { type AppModelOption } from "../../modelSelection";
import { useGT, useMessages } from "gt-react";
import { CircleAlertIcon } from "lucide-react";
import { MenuSeparator } from "../ui/menu";
import { chatRuntimeModeOptions } from "./ChatComposer.logic";
import { ChatAccessMenuItems, ChatModeControl, ChatSubModeMenuItems } from "./ChatModeControl";
import { CompactComposerControlsMenu } from "./CompactComposerControlsMenu";
import { ComposerControl } from "./ComposerControl";
import {
  ComposerFooterModeControls,
  ComposerModelPicker,
  type RuntimeModeOption,
} from "./ComposerFooterControls";
import type { EnvironmentId } from "@cctools/contracts/baseSchemas";
import type { ModelSelection } from "@cctools/contracts/modelSelection";
import type { ProviderDriverKind, ProviderInstanceId } from "@cctools/contracts/providerInstance";
import type { RuntimeMode } from "@cctools/contracts/providerPolicy";
import type { ServerProvider } from "@cctools/contracts/server";
import type { EffortDisplay } from "@cctools/contracts/settings";
import { cn } from "~/lib/utils";
import { resolveComposerTraitsInput } from "./composerProviderState";
import { useApplyThreadModelPick } from "./useApplyThreadModelPick";
import { useStableCallback } from "../../hooks/useStableCallback";
import {
  ComposerEffortColumn,
  ComposerPickerFooter,
  describeComposerEffort,
} from "./ComposerModelEffort";
import type { useComposerProviderModel } from "./useComposerProviderModel";
import { resolveComposerControlsOwnership } from "./composerControlsOwnership";

/**
 * The composer footer controls: the model picker (which also holds effort, speed and
 * permissions), mode controls and the overflow menu for blocks that do not fit. Rendered in the
 * expanded footer or the resting controls host.
 */
// Model and effort share one trigger; it stays filled while its popup is open.
const MODEL_TRIGGER_STATES = "data-popup-open:bg-accent data-popup-open:text-foreground";

export function ComposerControlsBar(props: {
  environmentId: EnvironmentId;
  workspaceCwd: string | null;
  routeKind: ChatComposerProps["routeKind"];
  routeThreadRef: ChatComposerProps["routeThreadRef"];
  draftId: ChatComposerProps["draftId"];
  selectedProvider: ProviderDriverKind;
  selectedInstanceId: ProviderInstanceId;
  selectedModel: string;
  selectedProviderModels: ServerProvider["models"];
  composerModelOptions: ReturnType<typeof useComposerProviderModel>["composerModelOptions"];
  reportedModelSelection: ChatComposerProps["reportedModelSelection"];
  promptUltrathink: PromptUltrathink;
  onPromptEdit: (edit: (prompt: string) => string) => void;
  effortDisplay: EffortDisplay;
  /** The strip under a new thread names the permissions, so the row does not repeat them. */
  permissionsShownInStrip: boolean;
  compatibleRuntimeMode: RuntimeMode;
  defaultRuntimeMode: RuntimeMode | undefined;
  compatibleRuntimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  handleRuntimeModeChange: (mode: RuntimeMode) => void;
  composerControlsCollapsed: boolean;
  composerControlsHidden: boolean;
  restingHiddenBlockCount: number;
  iconOnlyBlockCount: number;
  showProviderUnavailable: boolean;
  providerSetupInstanceId: ProviderInstanceId | undefined;
  onOpenProviderSetup: ChatComposerProps["onOpenProviderSetup"];
  onAddProvider: (() => void) | undefined;
  providerCatalogPending: boolean;
  isSendBusy: boolean;
  multipleModelsEnabled: boolean;
  multipleModelSelections: ChatComposerProps["multipleModelSelections"];
  onMultipleModelSelectionsChange: ChatComposerProps["onMultipleModelSelectionsChange"];
  selectedModelSelection: ModelSelection;
  onProviderModelSelect: ChatComposerProps["onProviderModelSelect"];
  activeThreadModelSelection: ChatComposerProps["activeThreadModelSelection"];
  selectedModelForPickerWithCustomFallback: string;
  lockedProvider: ChatComposerProps["lockedProvider"];
  lockedContinuationGroupKey: string | null;
  providerInstanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  keybindings: ChatComposerProps["keybindings"];
  modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<AppModelOption>>;
  terminalOpen: boolean;
  modelPickerOpen: StoreApi<boolean>;
  modelPickerIconClassName: string | undefined;
  getModelDisabledReason: ChatComposerProps["getModelDisabledReason"];
  /** Set for a chat: its mode pill and Work's Access replace the code mode and permissions controls. */
  chatSubMode: "chat" | "work" | undefined;
  chatRuntimeMode: RuntimeMode;
  /** Set while the chat is a draft, whose mode can still change. */
  onChatSubModeChange: ((mode: "chat" | "work") => void) | undefined;
}) {
  const {
    environmentId,
    routeKind,
    routeThreadRef,
    draftId,
    selectedProvider,
    selectedInstanceId,
    selectedModel,
    selectedProviderModels,
    composerModelOptions,
    reportedModelSelection,
    promptUltrathink,
    onPromptEdit,
    compatibleRuntimeMode,
    defaultRuntimeMode,
    compatibleRuntimeModeOptions,
    handleRuntimeModeChange,
    composerControlsCollapsed,
    composerControlsHidden,
    restingHiddenBlockCount: measuredHiddenBlockCount,
    iconOnlyBlockCount,
    showProviderUnavailable,
    providerSetupInstanceId,
    onOpenProviderSetup,
    onAddProvider,
    providerCatalogPending,
    isSendBusy,
    multipleModelsEnabled,
    multipleModelSelections,
    onMultipleModelSelectionsChange,
    selectedModelSelection,
    onProviderModelSelect,
    activeThreadModelSelection,
    selectedModelForPickerWithCustomFallback,
    lockedProvider,
    lockedContinuationGroupKey,
    providerInstanceEntries,
    keybindings,
    modelOptionsByInstance,
    terminalOpen,
    modelPickerOpen,
    modelPickerIconClassName,
    getModelDisabledReason,
    chatSubMode,
    chatRuntimeMode,
    onChatSubModeChange,
  } = props;
  const pickerOpen = useStore(modelPickerOpen);
  // oxlint-disable-next-line chatandcode/no-unreasoned-state-sync -- dismiss the portaled menu before hidden composer controls paint
  useLayoutEffect(() => {
    if (composerControlsHidden && pickerOpen) modelPickerOpen.setState(false);
  }, [composerControlsHidden, pickerOpen, modelPickerOpen]);
  const accessMatchesDefault = compatibleRuntimeMode === defaultRuntimeMode;
  const codeOwnership = resolveComposerControlsOwnership({
    matchesDefault: accessMatchesDefault || props.permissionsShownInStrip,
    collapsed: composerControlsCollapsed,
    measuredHiddenBlockCount,
  });
  // A chat lays out like a code thread, with its mode pill before Access:
  // Model | Chat or Work | Access (Work only). Blocks hide from the end.
  const chatBlockIds =
    chatSubMode === undefined ? null : ["chat-mode", ...(chatSubMode === "work" ? ["access"] : [])];
  const chatHiddenBlockIds =
    chatBlockIds === null
      ? null
      : chatBlockIds.slice(
          chatBlockIds.length - Math.min(measuredHiddenBlockCount, chatBlockIds.length),
        );
  const { accessDisplay, showModeBlock, overflowShowsPermissions, pickerOwnsModeShortcut } =
    codeOwnership;
  const hiddenRestingBlockIds: ReadonlyArray<string> =
    chatHiddenBlockIds ?? codeOwnership.hiddenBlockIds;
  const restingHiddenBlockCount = hiddenRestingBlockIds.length;
  const controlSize = composerControlsCollapsed ? "xs" : "sm";
  const gt = useGT();
  const m = useMessages();
  const applyThreadModelPick = useApplyThreadModelPick();
  const applyRouteThreadModelPick = useStableCallback(() => applyThreadModelPick(routeThreadRef));
  const traitsInput = resolveComposerTraitsInput({
    provider: selectedProvider,
    instanceId: selectedInstanceId,
    ...(routeKind === "server"
      ? { threadRef: routeThreadRef, onDraftModelOptionsChange: applyRouteThreadModelPick }
      : {}),
    ...(routeKind === "draft" && draftId ? { draftId } : {}),
    model: selectedModel,
    models: selectedProviderModels,
    modelOptions: composerModelOptions?.[selectedInstanceId],
    reportedModelSelection,
    promptUltrathink,
    onPromptEdit,
  });
  const effort = describeComposerEffort(traitsInput, props.effortDisplay, controlSize, m);
  const restingBlockDefs = [
    ...(chatSubMode === undefined
      ? []
      : [
          {
            id: "chat-mode",
            content: (
              <ChatModeControl
                chatSubMode={chatSubMode}
                size={controlSize}
                hidden={composerControlsHidden || hiddenRestingBlockIds.includes("chat-mode")}
                onChatSubModeChange={onChatSubModeChange}
              />
            ),
          },
        ]),
    ...(chatSubMode === "work"
      ? [
          {
            id: "access",
            content: (
              <ComposerFooterModeControls
                runtimeMode={chatRuntimeMode}
                runtimeModeOptions={chatRuntimeModeOptions(m)}
                size={controlSize}
                hidden={composerControlsHidden || hiddenRestingBlockIds.includes("access")}
                onRuntimeModeChange={handleRuntimeModeChange}
              />
            ),
          },
        ]
      : []),
    ...(chatSubMode !== undefined || !showModeBlock
      ? []
      : [
          {
            id: "mode",
            content: (
              <ComposerFooterModeControls
                runtimeMode={compatibleRuntimeMode}
                runtimeModeOptions={compatibleRuntimeModeOptions}
                size={controlSize}
                hidden={composerControlsHidden || restingHiddenBlockCount > 0}
                accessDisplay={accessDisplay}
                emphasized={!accessMatchesDefault}
                onRuntimeModeChange={handleRuntimeModeChange}
              />
            ),
          },
        ]),
  ];
  // A hidden chat block moves its choices into the overflow menu; a started
  // chat's pill is a plain label with nothing to move, so it opens no menu.
  const overflowBlockIds =
    onChatSubModeChange === undefined
      ? hiddenRestingBlockIds.filter((id) => id !== "chat-mode")
      : hiddenRestingBlockIds;
  const overflowChatSubModeChange = hiddenRestingBlockIds.includes("chat-mode")
    ? onChatSubModeChange
    : undefined;
  const overflowChatAccess = hiddenRestingBlockIds.includes("access");
  const overflowChatMenuContent =
    overflowChatSubModeChange !== undefined || overflowChatAccess ? (
      <>
        {overflowChatSubModeChange !== undefined && chatSubMode !== undefined ? (
          <ChatSubModeMenuItems
            chatSubMode={chatSubMode}
            onChatSubModeChange={overflowChatSubModeChange}
          />
        ) : null}
        {overflowChatSubModeChange !== undefined && overflowChatAccess ? <MenuSeparator /> : null}
        {overflowChatAccess ? (
          <ChatAccessMenuItems
            runtimeMode={chatRuntimeMode}
            onRuntimeModeChange={handleRuntimeModeChange}
          />
        ) : null}
      </>
    ) : null;
  // Its own element, so typing (which rebuilds the controls around it) leaves it cached.
  const composerModelPicker = (
    <ComposerModelPicker
      environmentId={environmentId}
      workspaceCwd={props.workspaceCwd}
      compact={false}
      isComposerOwned
      // The trigger grows away from this edge when its model or effort label changes.
      popupAlign={composerControlsCollapsed ? "start" : "end"}
      disabled={providerCatalogPending || isSendBusy}
      multipleModelsEnabled={multipleModelsEnabled}
      multipleModelSelections={multipleModelSelections}
      onMultipleModelSelectionsChange={onMultipleModelSelectionsChange}
      selectedModelSelection={selectedModelSelection}
      onProviderModelSelect={onProviderModelSelect}
      activeInstanceId={
        providerCatalogPending
          ? (activeThreadModelSelection?.instanceId ?? selectedInstanceId)
          : selectedInstanceId
      }
      model={
        providerCatalogPending
          ? (activeThreadModelSelection?.model ?? selectedModelForPickerWithCustomFallback)
          : selectedModelForPickerWithCustomFallback
      }
      lockedProvider={lockedProvider}
      lockedContinuationGroupKey={lockedContinuationGroupKey}
      instanceEntries={providerInstanceEntries}
      keybindings={keybindings}
      modelOptionsByInstance={modelOptionsByInstance}
      size={controlSize}
      triggerClassName={cn(
        "group/model-trigger",
        MODEL_TRIGGER_STATES,
        composerControlsCollapsed ? "min-w-13 shrink text-xs!" : "min-w-13",
      )}
      triggerSuffix={effort.suffix}
      triggerDetail={effort.detail}
      triggerShortcuts={
        chatSubMode === undefined && pickerOwnsModeShortcut
          ? "composer.effort composer.mode"
          : "composer.effort"
      }
      effortColumn={<ComposerEffortColumn traits={traitsInput} />}
      footer={
        <ComposerPickerFooter
          traits={traitsInput}
          runtimeMode={compatibleRuntimeMode}
          runtimeModeOptions={compatibleRuntimeModeOptions}
          // A chat keeps Work's Access in its own control instead.
          showPermissions={chatSubMode === undefined}
          onRuntimeModeChange={handleRuntimeModeChange}
        />
      }
      terminalOpen={terminalOpen}
      open={pickerOpen && !composerControlsHidden}
      instanceIndicatorBackground={
        composerControlsCollapsed
          ? "color-mix(in srgb, var(--chat-composer-glass-surface) var(--glass-opacity), transparent)"
          : "var(--contrast-input)"
      }
      {...(modelPickerIconClassName
        ? { activeProviderIconClassName: modelPickerIconClassName }
        : {})}
      onOpenChange={modelPickerOpen.setState}
      getModelDisabledReason={getModelDisabledReason}
      onOpenProviderSetup={onOpenProviderSetup}
      {...(onAddProvider ? { onAddProvider } : {})}
    />
  );
  return showProviderUnavailable ? (
    <ComposerControl
      type="button"
      disabled={!providerSetupInstanceId}
      onClick={() => {
        if (providerSetupInstanceId) {
          onOpenProviderSetup(providerSetupInstanceId);
        }
      }}
      data-chat-provider-unavailable="true"
      className="shrink-0"
    >
      <CircleAlertIcon className="size-4" />
      {providerSetupInstanceId ? gt`Open provider settings` : gt`No provider available`}
    </ComposerControl>
  ) : (
    <>
      {composerModelPicker}

      <>
        {restingBlockDefs.map((def, index) => {
          const hidden = index >= restingBlockDefs.length - restingHiddenBlockCount;
          return (
            <div
              key={def.id}
              data-resting-block={def.id}
              data-composer-block-icon-only={
                index >= restingBlockDefs.length - iconOnlyBlockCount ? "true" : "false"
              }
              aria-hidden={hidden || undefined}
              inert={hidden || undefined}
              className={cn(
                "flex w-max min-w-max shrink-0 items-center gap-1",
                hidden && "pointer-events-none invisible absolute",
                index >= restingBlockDefs.length - iconOnlyBlockCount &&
                  "[&_[data-composer-control-label]]:pointer-events-none [&_[data-composer-control-label]]:invisible [&_[data-composer-control-label]]:absolute [&_[data-composer-control-label]]:w-max [&_[data-composer-control-label]]:max-w-none [&_[data-composer-control-compact-icon]]:[visibility:inherit] [&_[data-composer-control-compact-icon]]:relative",
              )}
            >
              {def.content}
            </div>
          );
        })}
        <div
          data-resting-controls-overflow
          aria-hidden={overflowBlockIds.length === 0 || undefined}
          inert={overflowBlockIds.length === 0 || undefined}
          className={cn(
            "min-w-0 shrink-0",
            overflowBlockIds.length === 0 && "pointer-events-none invisible absolute",
          )}
        >
          <CompactComposerControlsMenu
            runtimeMode={compatibleRuntimeMode}
            runtimeModeOptions={compatibleRuntimeModeOptions}
            size={controlSize}
            hidden={composerControlsHidden || overflowBlockIds.length === 0}
            chatModeMenuContent={chatSubMode === undefined ? undefined : overflowChatMenuContent}
            // Permissions join the overflow only when their normal home is in it.
            showPermissions={overflowShowsPermissions}
            onRuntimeModeChange={handleRuntimeModeChange}
          />
        </div>
      </>
    </>
  );
}
