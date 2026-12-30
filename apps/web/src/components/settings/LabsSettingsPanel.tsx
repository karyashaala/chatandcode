import {
  backgroundCompactionDescription,
  managedCapabilityDenial,
} from "@cctools/client-runtime/contract-labels";
import { resolveProviderInstanceDisplayName } from "@cctools/client-runtime/state/provider-instance-display";
import { useAuth } from "@clerk/react";
import { Link } from "@tanstack/react-router";
import { TriangleAlertIcon, XIcon } from "lucide-react";
import {
  DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT,
  MAX_WORKFLOW_SKIPPED_RUNS_KEPT,
  textGeneratorForSelection,
} from "@cctools/contracts/settings";
import { createModelSelection, pickModelSelection } from "@cctools/shared/model";
import { resolveThreadSummaryModelSelection } from "@cctools/shared/serverSettings";
import { T, useGT, useMessages } from "gt-react";

import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import {
  updateClientSettings,
  useClientSettings,
  useClientSettingsHydrationStatus,
} from "~/hooks/useSettings";
import { getTextGenerationModelOptionsByInstance } from "../../modelSelection";
import { useEnvironmentProviders } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../../state/server";
import { textGeneratorDisplayName, useTextGenerationTargets } from "../../textGenerators";
import { resolveModelPickerSelectedModel } from "../chat/ModelPickerContent";
import { retainedModelWhileProviderLocked } from "../chat/ProviderModelPicker.logic";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { useT3ConnectAuthPrompt } from "../clerk/useT3ConnectAuthPrompt";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { Button } from "../ui/button";
import { NumberField, NumberFieldGroup, NumberFieldInput } from "../ui/number-field";
import { Switch } from "../ui/switch";
import { commitNumberFieldOnEnter } from "./commitNumberFieldOnEnter";
import { ComputerUseSettings } from "./IntegrationsSettings";
import { ScopedSwitch } from "./ScopedSwitch";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedModelDisabledReason } from "./useScopedModelAvailability";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { useOptionalSettingsScope, useSettingsScope } from "./SettingsScopeContext";
import { firstManagedDenial, usePrimaryManagedPolicy } from "~/state/managedPolicy";
import { threadPopoutsSupported } from "~/threadPopoutStore";

export function LabsSettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer banner={<LabsNotice />}>
      <SettingsSection id="beta" title={gt`Beta`}>
        <BoringSidebarRow />
        <PinnedSectionRow />
        <ThreadGroupsRow />
        <ThreadSummariesRow />
        <AskCardsRow />
        <DesignModeRow />
        <ThreadGroupTintRow />
        <BroadcastModeRow />
        {threadPopoutsSupported ? <ThreadPopoutWindowsRow /> : null}
        {/* Clerk is only mounted when this build has ChatAndCode Connect. */}
        {hasCloudPublicConfig() ? <GuestLinksRowWithSignIn /> : <GuestLinksRow />}
        <WorkflowsRow />
        <WorkflowSkippedRunsRow />
        <BackgroundCompactionRow />
        <FastWorktreeCheckoutRow />
        <DeleteOldToolCallsRow />
      </SettingsSection>
      <ComputerUseSettings />
    </SettingsPageContainer>
  );
}

function LabsNotice() {
  const gt = useGT();
  const hydrationStatus = useClientSettingsHydrationStatus();
  const dismissed = useClientSettings((settings) => settings.labsWarningAccepted);
  if (hydrationStatus === "pending" || dismissed) return null;
  return (
    <Alert variant="warning" controlAlignment="first-line">
      <TriangleAlertIcon />
      <AlertTitle>
        <T>These are EXPERIMENTAL features.</T>
      </AlertTitle>
      <AlertDescription>
        <T>Things here can break, change and disappear at any point</T>
      </AlertDescription>
      <AlertAction>
        <Button
          aria-label={gt`Dismiss`}
          onClick={() => void updateClientSettings({ labsWarningAccepted: true })}
          size="icon-xs"
          variant="ghost-muted"
        >
          <XIcon />
        </Button>
      </AlertAction>
    </Alert>
  );
}

function BoringSidebarRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("boring-sidebar")}
      devicePreference
      description={gt`Group sidebar threads into project folders. Pinned threads stay on top, and Snoozed and Settled stay below the folders.`}
      control={
        <Switch
          checked={settings.boringSidebarEnabled}
          onCheckedChange={(checked) => updateSettings({ boringSidebarEnabled: Boolean(checked) })}
          aria-label={gt`Boring sidebar (group by project)`}
        />
      }
    >
      {settings.boringSidebarEnabled ? (
        <div className="mt-2 mb-2 border-l-2 border-border/60 ps-3">
          <BoringSidebarMultilineRow />
        </div>
      ) : null}
    </SettingsRow>
  );
}

function ThreadGroupsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("thread-groups")}
      settingKeys={["threadGroupsEnabled"]}
      description={gt`In the sidebar, choose Add to group… or Move to group… (under Organize if shown). Forks and agent-started threads join automatically. Subagents stay separate.`}
      control={
        <ScopedSwitch
          settingKeys={["threadGroupsEnabled"]}
          checked={settings.threadGroupsEnabled}
          onCheckedChange={(checked) => updateSettings({ threadGroupsEnabled: Boolean(checked) })}
          aria-label={gt`Thread groups`}
        />
      }
    />
  );
}

function ThreadSummariesRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("thread-summaries")}
      settingKeys={["threadSummariesEnabled"]}
      description={gt`Add a Summary tab to threads: where each one stands, what waits on you and what was decided. This machine has a model write it and update it after each turn. While off, nothing is written.`}
      control={
        <ScopedSwitch
          settingKeys={["threadSummariesEnabled"]}
          checked={settings.threadSummariesEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ threadSummariesEnabled: Boolean(checked) })
          }
          aria-label={gt`Thread summaries`}
        />
      }
    >
      {settings.threadSummariesEnabled ? (
        <div className="mt-2 mb-2 border-l-2 border-border/60 ps-3">
          <ThreadSummaryModelRow />
        </div>
      ) : null}
    </SettingsRow>
  );
}

function ThreadSummaryModelRow() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const { environment, connectedEnvironments, targets: scopeTargets } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const providersByEnvironment = useEnvironmentProviders();
  const providers =
    (environment?.serverConfig
      ? providersByEnvironment.get(environment.environmentId)
      : undefined) ?? EMPTY_SERVER_PROVIDERS;
  const targets = useTextGenerationTargets({
    environmentId: environment?.environmentId ?? null,
    settings,
    providers: providers.filter((provider) => provider.supportsTextGeneration !== false),
    projectId: null,
    selections: [settings.threadSummaryModelSelection, settings.textGenerationModelSelection],
  });
  const instanceEntries = targets.entries;
  const hasProvider = instanceEntries.some((entry) => entry.enabled && entry.isAvailable);
  const dedicated = settings.threadSummaryModelSelection !== null;
  // Summaries never fall back to another model, so the picker and the line show the one used.
  const selection = resolveThreadSummaryModelSelection(settings);
  const provider =
    instanceEntries.find((entry) => entry.instanceId === selection.instanceId)?.displayName ??
    selection.instanceId;
  const lines = scopeTargets.map(({ environmentId, settings: own }) => {
    const { instanceId } = resolveThreadSummaryModelSelection(own);
    const generator = textGeneratorForSelection(own, instanceId);
    const snapshot = providersByEnvironment
      .get(environmentId)
      ?.find((entry) => entry.instanceId === instanceId && entry.supportsTextGeneration !== false);
    return {
      billed: generator !== undefined,
      // Ids are local to each environment, so environments compare by the names the line prints.
      names: JSON.stringify(
        generator
          ? [textGeneratorDisplayName(generator), generator.baseUrl]
          : [snapshot ? resolveProviderInstanceDisplayName(snapshot) : instanceId],
      ),
    };
  });
  const mixed = new Set(lines.map((line) => line.names)).size > 1;
  const billed = lines.some((line) => line.billed);
  const modelOptionsByInstance = getTextGenerationModelOptionsByInstance(
    settings,
    targets.providers,
    selection.instanceId,
    selection.model,
  );
  const instanceEntry = instanceEntries.find((entry) => entry.instanceId === selection.instanceId);
  // Unlisted, the picker would name the instance's first model instead of the saved one.
  const options = modelOptionsByInstance.get(selection.instanceId) ?? [];
  const pickerSubstitutes =
    options.length > 0 &&
    instanceEntry?.driverKind !== "opencode" &&
    instanceEntry?.driverKind !== "antigravity" &&
    resolveModelPickerSelectedModel({
      driverKind: instanceEntry?.driverKind,
      model: selection.model,
      options,
    }) === undefined &&
    retainedModelWhileProviderLocked(instanceEntry ?? null, selection.model) === undefined;
  const modelDisabledReason = useScopedModelDisabledReason(
    "threadSummaryModelSelection",
    settings,
    instanceEntries,
  );
  const setModel = (next: ReturnType<typeof createModelSelection>) => {
    if (modelDisabledReason(next.instanceId, next.model)) return;
    updateSettings({ threadSummaryModelSelection: next });
  };
  return (
    <SettingsRow
      serverScoped
      settingKeys={["threadSummaryModelSelection"]}
      {...searchableSetting("thread-summary-model")}
      description={gt`Model that writes summaries. When disabled, use the text generation model configured for this environment.`}
      status={
        mixed
          ? billed
            ? gt`These environments use different summary models, and each reads the chats it summarizes. Updates on an API-key model are billed to that key.`
            : gt`These environments use different summary models, and each reads the chats it summarizes.`
          : billed
            ? gt`${{ provider }} reads the chats it summarizes. Each update is billed to that API key.`
            : gt`${{ provider }} reads the chats it summarizes.`
      }
      control={
        connectedEnvironments.length === 0 ? (
          <span className="text-sm text-muted-foreground">
            <T>Connect an environment first.</T>
          </span>
        ) : (
          <div className="flex min-w-0 flex-wrap items-center gap-2 @min-[32rem]/settings-row:justify-end">
            {dedicated && !hasProvider ? (
              <span className="text-sm text-muted-foreground">
                <T>No text generation providers available.</T>
              </span>
            ) : null}
            {/* A saved model that is no longer listed still shows, so a replacement can be picked. */}
            {dedicated && hasProvider ? (
              <>
                <ProviderModelPicker
                  environmentId={environment?.environmentId ?? null}
                  activeInstanceId={selection.instanceId}
                  model={selection.model}
                  lockedProvider={null}
                  instanceEntries={instanceEntries}
                  modelOptionsByInstance={modelOptionsByInstance}
                  triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                  {...(pickerSubstitutes ? { triggerLabel: selection.model } : {})}
                  getModelDisabledReason={modelDisabledReason}
                  onInstanceModelChange={(instanceId, model) =>
                    setModel(pickModelSelection(selection, instanceId, model))
                  }
                />
                {instanceEntry ? (
                  <TraitsPicker
                    provider={instanceEntry.driverKind}
                    models={instanceEntry.models}
                    model={selection.model}
                    modelOptions={selection.options ?? []}
                    allowPromptInjectedEffort={false}
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    onModelOptionsChange={(options) =>
                      setModel(createModelSelection(selection.instanceId, selection.model, options))
                    }
                  />
                ) : null}
              </>
            ) : null}
            <Switch
              checked={dedicated}
              disabled={!dedicated && !hasProvider}
              onCheckedChange={(checked) =>
                updateSettings({
                  threadSummaryModelSelection: checked
                    ? createModelSelection(
                        settings.textGenerationModelSelection.instanceId,
                        settings.textGenerationModelSelection.model,
                        settings.textGenerationModelSelection.options,
                      )
                    : null,
                })
              }
              aria-label={gt`Use a separate model`}
            />
          </div>
        )
      }
    />
  );
}

function AskCardsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("ask-cards")}
      settingKeys={["askCardsEnabled"]}
      description={gt`Agents ask with cards you tap instead of typed questions.`}
      control={
        <ScopedSwitch
          settingKeys={["askCardsEnabled"]}
          checked={settings.askCardsEnabled}
          onCheckedChange={(checked) => updateSettings({ askCardsEnabled: Boolean(checked) })}
          aria-label={gt`Ask cards`}
        />
      }
    />
  );
}

function DesignModeRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("design-mode")}
      settingKeys={["designModeEnabled"]}
      description={gt`Start design chats from a project's Designs page. Turn it on for each machine. While off, its menu items are hidden and the page says it is off; existing design chats keep working.`}
      control={
        <ScopedSwitch
          settingKeys={["designModeEnabled"]}
          checked={settings.designModeEnabled}
          onCheckedChange={(checked) => updateSettings({ designModeEnabled: Boolean(checked) })}
          aria-label={gt`Design mode`}
        />
      }
    />
  );
}

function ThreadGroupTintRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("thread-group-tint")}
      devicePreference
      description={gt`Tint a thread group and its threads with the group's icon color.`}
      control={
        <Switch
          checked={settings.sidebarThreadGroupTint}
          onCheckedChange={(checked) =>
            updateSettings({ sidebarThreadGroupTint: Boolean(checked) })
          }
          aria-label={gt`Group color background`}
        />
      }
    />
  );
}

function BoringSidebarMultilineRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("boring-sidebar-multiline")}
      devicePreference
      className="px-0 py-2 sm:px-0"
      description={gt`Show folder threads on two lines: the title, then the items you place on the sidebar thread card in Appearance.`}
      control={
        <Switch
          checked={settings.boringSidebarMultilineRows}
          onCheckedChange={(checked) =>
            updateSettings({ boringSidebarMultilineRows: Boolean(checked) })
          }
          aria-label={gt`Two-line folder rows`}
        />
      }
    />
  );
}

function BroadcastModeRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("broadcast-mode")}
      devicePreference
      description={gt`Hide detected emails, IP addresses and API keys on screen. Some details may still be visible. Sent and copied text stays unchanged.`}
      control={
        <Switch
          checked={settings.broadcastMode}
          onCheckedChange={(broadcastMode) => updateSettings({ broadcastMode })}
          aria-label={searchableSetting("broadcast-mode").title}
        />
      }
    />
  );
}

function ThreadPopoutWindowsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("thread-popout-windows")}
      devicePreference
      description={gt`Open a thread in its own window, from its title or right-click menu.`}
      control={
        <Switch
          checked={settings.threadPopoutWindowsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ threadPopoutWindowsEnabled: Boolean(checked) })
          }
          aria-label={gt`Thread pop-out windows`}
        />
      }
    />
  );
}

function PinnedSectionRow() {
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("pinned-section")}
      description={gt`Show Pinned and In play headers at the top of the sidebar that fold like Working. Pinned rows drop the hover Settle button, since settling also unpins.`}
      control={
        <Switch
          checked={settings.sidebarPinnedSectionEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ sidebarPinnedSectionEnabled: Boolean(checked) })
          }
          aria-label={gt`Pinned section`}
        />
      }
    />
  );
}

/** Signed out of ChatAndCode Connect, the row offers to sign in instead of its switch. */
function GuestLinksRowWithSignIn() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const { isSignedIn } = useAuth();
  const { openAuthPrompt } = useT3ConnectAuthPrompt();
  // `isSignedIn` is undefined until Clerk loads.
  if (isSignedIn !== false) return <GuestLinksRow />;
  return (
    <SettingsRow
      {...searchableSetting("guest-links")}
      description={gt`Share a thread with a guest who watches it live in a browser and sends messages you approve. Sign in to ChatAndCode Connect to use guest links.`}
      control={
        <Button size="sm" variant="outline" onClick={openAuthPrompt}>
          <T>Sign in</T>
        </Button>
      }
    />
  );
}

function GuestLinksRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const messages = useMessages();
  const scope = useOptionalSettingsScope();
  const primaryPolicy = usePrimaryManagedPolicy();
  // Guests arrive through ChatAndCode Connect, so a policy that turns Connect off turns this off too.
  const connectDenial = firstManagedDenial(
    scope
      ? scope.connectedEnvironments.map((environment) => environment.serverConfig?.managedPolicy)
      : [primaryPolicy],
    (policy) => managedCapabilityDenial(policy, "connect", messages),
  );
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("guest-links")}
      settingKeys={["guestSharingEnabled"]}
      // Turning guest links off still works without ChatAndCode Connect.
      managed={settings.guestSharingEnabled ? undefined : connectDenial}
      description={
        <T>
          Share a thread with a guest who watches it live in a browser and sends messages you
          approve. Needs ChatAndCode Connect: link this machine in{" "}
          <Link to="/settings/access" className="underline underline-offset-2">
            Sharing & access
          </Link>
          . Turning it off stops every guest link.
        </T>
      }
      control={
        <ScopedSwitch
          settingKeys={["guestSharingEnabled"]}
          checked={settings.guestSharingEnabled}
          onCheckedChange={(checked) => updateSettings({ guestSharingEnabled: Boolean(checked) })}
          aria-label={gt`Guest links`}
        />
      }
    />
  );
}

function WorkflowsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("workflows-beta")}
      settingKeys={["workflowsEnabled"]}
      description={gt`Run multi-step workflows from files in the workflows folder of this server's ChatAndCode home. Open them from the command palette. While off, nothing in that folder runs; runs wait until it is on again.`}
      control={
        <ScopedSwitch
          settingKeys={["workflowsEnabled"]}
          checked={settings.workflowsEnabled}
          onCheckedChange={(checked) => updateSettings({ workflowsEnabled: Boolean(checked) })}
          aria-label={gt`Workflows`}
        />
      }
    />
  );
}

const NO_GROUPING: Intl.NumberFormatOptions = { useGrouping: false };

function WorkflowSkippedRunsRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["workflowSkippedRunsKept"]);
  const gt = useGT();
  if (!settings.workflowsEnabled) return null;
  const kept = settings.workflowSkippedRunsKept;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("workflow-skipped-runs")}
      settingKeys={["workflowSkippedRunsKept"]}
      description={gt`How many skipped runs each workflow keeps in its history. Older skipped runs are deleted; runs that did something are always kept.`}
      resetAction={
        mixed || kept !== DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT ? (
          <SettingResetButton
            ariaLabel={gt`Reset skipped runs kept to default`}
            onClick={() =>
              updateSettings({ workflowSkippedRunsKept: DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT })
            }
          />
        ) : null
      }
      control={
        <div className="w-24">
          <NumberField
            value={mixed ? null : kept}
            min={0}
            max={MAX_WORKFLOW_SKIPPED_RUNS_KEPT}
            format={NO_GROUPING}
            size="sm"
            onValueCommitted={(value) => {
              if (value === null || !Number.isInteger(value) || (!mixed && value === kept)) return;
              updateSettings({ workflowSkippedRunsKept: value });
            }}
          >
            <NumberFieldGroup>
              <NumberFieldInput
                aria-label={gt`Skipped runs kept`}
                placeholder={mixed ? gt`Mixed` : undefined}
                onKeyDown={commitNumberFieldOnEnter}
              />
            </NumberFieldGroup>
          </NumberField>
        </div>
      }
    />
  );
}

function BackgroundCompactionRow() {
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  const m = useMessages();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("background-compaction-beta")}
      settingKeys={["backgroundCompactionEnabled"]}
      description={m(backgroundCompactionDescription)}
      control={
        <ScopedSwitch
          settingKeys={["backgroundCompactionEnabled"]}
          checked={settings.backgroundCompactionEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ backgroundCompactionEnabled: Boolean(checked) })
          }
          aria-label={gt`Background compaction`}
        />
      }
    />
  );
}

/** Shows only when every machine in scope is a Mac, since only macOS servers honor it. */
function FastWorktreeCheckoutRow() {
  const searchableSetting = useSearchableSetting();
  const { scope, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  if (
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    connectedEnvironments.length === 0 ||
    connectedEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.fastWorktreeCheckout !== true,
    )
  )
    return null;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("worktree-fast-checkout")}
      settingKeys={["fastWorktreeCheckout"]}
      description={gt`On a Mac, clone new worktrees from a checkout cached in the ChatAndCode home folder instead of writing every file. Uses Git’s normal checkout when it can’t. Turning it off deletes the cache.`}
      control={
        <ScopedSwitch
          settingKeys={["fastWorktreeCheckout"]}
          checked={settings.fastWorktreeCheckout}
          onCheckedChange={(checked) => updateSettings({ fastWorktreeCheckout: Boolean(checked) })}
          aria-label={gt`Fast worktree checkout`}
        />
      }
    />
  );
}

function DeleteOldToolCallsRow() {
  const searchableSetting = useSearchableSetting();
  const { scope, connectedEnvironments } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const gt = useGT();
  if (
    scope.kind === "project" ||
    scope.kind === "checkout" ||
    connectedEnvironments.length === 0 ||
    connectedEnvironments.some(
      (environment) =>
        environment.serverConfig?.environment.capabilities.deleteOldToolCalls !== true,
    )
  )
    return null;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("delete-old-tool-calls")}
      settingKeys={["deleteOldToolCalls"]}
      description={gt`Permanently delete tool calls and reasoning after a subagent is idle for 2 days or another thread for 30 days, and long tool input and output from before a compaction after 2 days. Messages and answers stay. Runs only when the database is over 1 GiB.`}
      control={
        <ScopedSwitch
          settingKeys={["deleteOldToolCalls"]}
          checked={settings.deleteOldToolCalls}
          onCheckedChange={(checked) => updateSettings({ deleteOldToolCalls: Boolean(checked) })}
          aria-label={gt`Delete old tool calls`}
        />
      }
    />
  );
}
