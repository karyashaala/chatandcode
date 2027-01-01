import { scopedSettingsAreMixed } from "@cctools/client-runtime/scoped-settings";
import { AuthSettingsWriteScope, EnvironmentAuthorizationError } from "@cctools/contracts/auth";
import type { EnvironmentId } from "@cctools/contracts/baseSchemas";
import {
  requiredScopesForServerSettingsPatch,
  DEFAULT_SERVER_SETTINGS,
  type ProjectScopedServerSettingKey,
  type ServerSettings,
  type UnifiedSettings,
} from "@cctools/contracts/settings";
import { useEnvironmentsWithScope } from "../../state/session";
import { readEnvironmentScope } from "../../state/session";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useMessages, msg } from "gt-react";

import { persistClientSettingsPatch, useMergedSettings } from "../../hooks/useSettings";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readEnvironment } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { toastManager } from "../ui/toast";
import { useOptionalSettingsScope, useSettingsScope } from "./SettingsScopeContext";
import {
  createScopedSettingsWriter,
  narrowSettingsScope,
  pendingScopedWritesAtom,
  planProjectOverridesClear,
  planScopedSettingsClear,
  planScopedSettingsPatch,
  scopedSettingsSource,
  settlePendingScopedWrites,
  type ProjectOverrideEntry,
  type ScopedSettingsPatch,
  type ScopedSettingsTarget,
  type SettingField,
} from "./scopedSettings";
import { targetsLackingModel } from "./useScopedModelAvailability";

const readSettings = (environmentId: EnvironmentId) =>
  readEnvironment(environmentId)?.serverConfig?.settings ?? null;
const writeScopedSettings = createScopedSettingsWriter(readSettings);

export function useScopedSettings<T = UnifiedSettings>(
  selector?: (settings: UnifiedSettings) => T,
): T {
  const { target } = useSettingsScope();
  return useMergedSettings(target?.settings ?? DEFAULT_SERVER_SETTINGS, selector);
}

export function useScopedSettingsMixed(keys: readonly (keyof ServerSettings)[]): boolean {
  const { targets } = useSettingsScope();
  return scopedSettingsAreMixed(targets, keys);
}

export function useScopedSettingSource(keys: readonly (keyof ServerSettings)[]) {
  const { targets } = useSettingsScope();
  return scopedSettingsSource(targets, keys);
}

function useRunScopedPlan() {
  const m = useMessages();
  const persistServer = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  return async (
    environments: Parameters<typeof writeScopedSettings>[0],
    planner: Parameters<typeof writeScopedSettings>[1],
    onFailed?: () => void,
  ): Promise<{ readonly saved: boolean; readonly message: string | null }> => {
    const plan = planner(environments);
    if (plan.unavailableReason) {
      toastManager.add({
        type: "warning",
        title: m(msg("Setting not saved")),
        description: plan.unavailableReason,
      });
      onFailed?.();
      return { saved: false, message: plan.unavailableReason };
    }
    const save = {};
    const settle = (environmentId: EnvironmentId, saved?: ServerSettings) =>
      appAtomRegistry.update(pendingScopedWritesAtom, (writes) =>
        settlePendingScopedWrites(
          writes,
          { save, environmentId },
          (id) => readSettings(id) ?? undefined,
          saved,
        ),
      );
    appAtomRegistry.update(pendingScopedWritesAtom, (writes) => [
      ...writes,
      ...plan.serverWrites.map((write) => ({ ...write, save, plan: planner })),
    ]);
    try {
      const { failedEnvironments, savedEnvironments, savedEnvironmentCount } =
        await writeScopedSettings(
          environments,
          planner,
          async (request) => {
            appAtomRegistry.update(pendingScopedWritesAtom, (writes) =>
              writes.map((write) =>
                write.save === save && write.environmentId === request.environmentId
                  ? { ...write, patch: request.input.patch, plan: undefined }
                  : write,
              ),
            );
            const missing = requiredScopesForServerSettingsPatch(request.input.patch).find(
              (scope) => !readEnvironmentScope(request.environmentId, scope),
            );
            const result = missing
              ? AsyncResult.failure(
                  Cause.fail(
                    new EnvironmentAuthorizationError({
                      requiredScope: missing,
                      message: m(msg("This connection lacks permission to change these settings.")),
                    }),
                  ),
                )
              : await persistServer(request).catch((error: unknown) => {
                  settle(request.environmentId);
                  throw error;
                });
            settle(request.environmentId, result._tag === "Success" ? result.value : undefined);
            return result;
          },
          persistClientSettingsPatch,
        );
      if (failedEnvironments.length === 0) return { saved: true, message: null };
      onFailed?.();
      const message = [
        ...failedEnvironments.map(({ label, message }) =>
          m(msg`Could not save on ${{ label }}: ${{ message }}`),
        ),
        ...(savedEnvironmentCount > 0
          ? [
              m(
                msg`Saved on ${{ environments: savedEnvironments.map(({ label }) => label).join(", ") }}.`,
              ),
            ]
          : []),
      ].join("\n");
      toastManager.add({
        type: "error",
        title:
          savedEnvironmentCount > 0
            ? m(msg("Setting saved on some environments"))
            : m(msg("Setting not saved")),
        description: message,
      });
      return { saved: false, message };
    } catch (error) {
      onFailed?.();
      const message =
        error instanceof Error ? error.message : m(msg("The save failed. Try again."));
      toastManager.add({
        type: "error",
        title: m(msg("Setting not saved")),
        description: message,
      });
      return { saved: false, message };
    }
  };
}

export function useUpdateScopedSettings() {
  const m = useMessages();
  const { scope, environments, deviceOnly, targets, target } = useSettingsScope();
  const run = useRunScopedPlan();
  /**
   * `onFailed` runs when any target rejects or drops the patch, so a draft can fall back. `source`
   * is the target the values come from, when that is not the one shown.
   */
  return async (
    patch: ScopedSettingsPatch,
    options?: { readonly onFailed?: () => void; readonly source?: ScopedSettingsTarget },
  ) => {
    const source = options?.source ?? target;
    const lacking = source && targets.length > 1 ? targetsLackingModel(targets, source, patch) : [];
    if (lacking.length > 0) {
      toastManager.add({
        type: "warning",
        title: m(
          msg`Model unavailable on ${{ environments: [...new Set(lacking.map(({ label }) => label))].join(", ") }}. Kept the existing selection there.`,
        ),
      });
      if (lacking.length === targets.length) {
        options?.onFailed?.();
        return { saved: false, message: null };
      }
    }
    const receivingScope =
      lacking.length === 0
        ? scope
        : narrowSettingsScope(
            scope,
            targets.filter((candidate) => !lacking.includes(candidate)),
          );
    return run(
      environments,
      (current) => planScopedSettingsPatch(receivingScope, current, patch, { deviceOnly }, m),
      options?.onFailed,
    );
  };
}

export function useClearScopedSettings() {
  const m = useMessages();
  const context = useOptionalSettingsScope();
  const run = useRunScopedPlan();
  return (keys: readonly ProjectScopedServerSettingKey[], field?: SettingField) => {
    if (context === null) return;
    void run(context.environments, (current) =>
      planScopedSettingsClear(context.scope, current, keys, field, m),
    );
  };
}

export function useClearProjectOverrides() {
  const m = useMessages();
  const context = useOptionalSettingsScope();
  const run = useRunScopedPlan();
  return (
    entries: readonly ProjectOverrideEntry[],
    keys: readonly ProjectScopedServerSettingKey[],
    field?: SettingField,
  ) => {
    if (context === null) return;
    void run(context.environments, (current) =>
      planProjectOverridesClear(current, entries, keys, field, m),
    );
  };
}

export function useScopedSettingsWriteAllowed() {
  const { connectedEnvironments } = useSettingsScope();
  const writable = useEnvironmentsWithScope(connectedEnvironments, AuthSettingsWriteScope);
  return (
    connectedEnvironments.length > 0 &&
    connectedEnvironments.every((target) => writable.has(target.environmentId))
  );
}
