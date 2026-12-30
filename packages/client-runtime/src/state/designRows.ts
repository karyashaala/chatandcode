import type { DesignId } from "@cctools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@cctools/contracts/environment";
import { scopeThreadRef } from "../environment/scoped.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import { toSortableTimestamp } from "./threadSort.ts";

interface DesignRow {
  readonly designId: DesignId;
  readonly title: string;
  readonly latestVersion: number;
  readonly updatedAt: string;
  readonly threadRef: ScopedThreadRef;
}

export function designRows(
  shells: ReadonlyArray<
    Pick<EnvironmentThreadShell, "environmentId" | "id" | "title" | "design" | "updatedAt">
  >,
): ReadonlyArray<DesignRow> {
  const rows = new Map<DesignId, DesignRow>();
  const timestamp = (row: { readonly updatedAt: string }) =>
    toSortableTimestamp(row.updatedAt) ?? 0;
  for (const shell of shells) {
    if (!shell.design) continue;
    const { designId, latestVersion } = shell.design;
    const current = rows.get(designId);
    if (!current || timestamp(shell) > timestamp(current)) {
      rows.set(designId, {
        designId,
        title: shell.title,
        latestVersion: Math.max(current?.latestVersion ?? 0, latestVersion),
        updatedAt: shell.updatedAt,
        threadRef: scopeThreadRef(shell.environmentId, shell.id),
      });
    } else if (latestVersion > current.latestVersion) {
      rows.set(designId, { ...current, latestVersion });
    }
  }
  return [...rows.values()].sort(
    (a, b) => timestamp(b) - timestamp(a) || a.designId.localeCompare(b.designId),
  );
}

export const designVersionPath = (slug: string, version: number) =>
  `.design/${slug}/v${version}/index.html`;

export const designVersionsNewestFirst = (latestVersion: number): ReadonlyArray<number> =>
  Array.from({ length: latestVersion }, (_, index) => latestVersion - index);

/** The picked version stays shown until a newer version is published. */
export const shownDesignVersion = (
  pick: { readonly version: number; readonly atLatest: number } | null,
  latestVersion: number,
) => (pick !== null && pick.atLatest === latestVersion ? pick.version : latestVersion);
