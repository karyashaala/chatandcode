import { thrownErrorMessage } from "@cctools/client-runtime/errors";
import {
  designVersionPath,
  designVersionsNewestFirst,
  shownDesignVersion,
} from "@cctools/client-runtime/state/design-rows";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@cctools/client-runtime/state/runtime";
import { AuthPreviewOperateScope } from "@cctools/contracts/auth";
import type { ScopedThreadRef } from "@cctools/contracts/environment";
import { resolvePathLinkTarget } from "@cctools/shared/fileLinks";
import { T, useGT, useMessages } from "gt-react";
import { Globe2 } from "lucide-react";
import { useState } from "react";

import { openFileInPreview } from "~/browser/openFileInPreview";
import { usePreviewAvailable } from "~/browser/previewRuntime";
import { isElectron } from "~/env";
import { assetEnvironment } from "~/state/assets";
import { useQuietThreadShellSelector } from "~/state/entities";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { previewEnvironment } from "~/state/preview";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { WorkspaceBrowserPreview } from "../files/FilePreviewPanel";
import { FILE_SURFACE_SUBHEADER_CLASS, FileSurfaceAction } from "../files/fileSurfaceChrome";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { stackedThreadToast, toastManager } from "../ui/toast";

export default function DesignPanel(props: {
  readonly threadRef: ScopedThreadRef;
  readonly workspaceRoot: string | undefined;
  readonly workspaceMutationId: string | null;
}) {
  const { threadRef, workspaceRoot } = props;
  const { environmentId } = threadRef;
  const gt = useGT();
  const m = useMessages();
  const slug = useQuietThreadShellSelector(threadRef, (shell) => shell?.design?.slug ?? null);
  const latestVersion = useQuietThreadShellSelector(
    threadRef,
    (shell) => shell?.design?.latestVersion ?? 0,
  );
  const [pick, setPick] = useState<{ version: number; atLatest: number } | null>(null);
  const version = shownDesignVersion(pick, latestVersion);
  const fileAccess = useFilesystemReadAccess(environmentId, m);
  const canOperatePreview = useEnvironmentScope(environmentId, AuthPreviewOperateScope);
  const previewAvailable = usePreviewAvailable(environmentId);
  const httpBaseUrl = useEnvironmentHttpBaseUrl(environmentId);
  const createAssetUrl = useAtomQueryRunner(assetEnvironment.createUrl, {
    reportFailure: false,
    refresh: true,
  });
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });

  if (slug === null || workspaceRoot === undefined) return null;
  if (latestVersion === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
        {gt`No version yet`}
      </div>
    );
  }
  if (!fileAccess.canReadFiles) {
    if (fileAccess.isPending) {
      return (
        <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          <T>Checking file access...</T>
        </div>
      );
    }
    return (
      <div className="p-4 text-sm text-muted-foreground">
        {fileAccess.error ?? gt`This connection cannot read host files.`}
      </div>
    );
  }
  const versions = designVersionsNewestFirst(latestVersion);
  const relativePath = designVersionPath(slug, version);
  const absolutePath = resolvePathLinkTarget(relativePath, workspaceRoot);
  const openInBrowser = () => {
    if (!httpBaseUrl) return;
    void openFileInPreview({
      threadRef,
      filePath: absolutePath,
      workspaceRoot,
      httpBaseUrl,
      createAssetUrl,
      openPreview,
    }).then((result) => {
      if (result._tag === "Success" || isAtomCommandInterrupted(result)) return;
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Unable to open file in browser`,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
        }),
      );
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <div className={FILE_SURFACE_SUBHEADER_CLASS} data-surface-subheader>
        <Select
          value={version}
          onValueChange={(value) => {
            if (value !== null) setPick({ version: value, atLatest: latestVersion });
          }}
          items={versions.map((value) => ({
            value,
            label: gt`Version ${{ version: value }}`,
          }))}
        >
          <SelectTrigger size="compact" className="w-auto min-w-0" aria-label={gt`Design`}>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {versions.map((value) => (
              <SelectItem key={value} value={value}>
                {gt`Version ${{ version: value }}`}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <div className="min-w-0 flex-1" />
        {isElectron && canOperatePreview && previewAvailable ? (
          <FileSurfaceAction label={gt`Open in browser`} onPress={openInBrowser}>
            <Globe2 className="size-3.5" />
          </FileSurfaceAction>
        ) : null}
      </div>
      <WorkspaceBrowserPreview
        key={absolutePath}
        environmentId={environmentId}
        threadRef={threadRef}
        draft={false}
        absolutePath={absolutePath}
        workspaceRoot={workspaceRoot}
        title={relativePath}
        workspaceMutationId={props.workspaceMutationId}
      />
    </div>
  );
}
