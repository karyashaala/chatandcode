import { DesignId, EnvironmentId, ThreadId } from "@cctools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { designRows } from "./designRows.ts";

it("lists active and archived designs newest first and skips ordinary threads", () => {
  const environmentId = EnvironmentId.make("local");
  const shells = [
    {
      environmentId,
      id: ThreadId.make("thread-1"),
      title: "Settings",
      design: { designId: DesignId.make("design-1"), slug: "settings", latestVersion: 2 },
      updatedAt: "2026-12-17T12:00:00Z",
      archivedAt: null,
    },
    {
      environmentId,
      id: ThreadId.make("thread-2"),
      title: "Fix a bug",
      updatedAt: "2026-12-19T12:00:00Z",
      archivedAt: null,
    },
    {
      environmentId,
      id: ThreadId.make("thread-3"),
      title: "Home",
      design: { designId: DesignId.make("design-2"), slug: "home", latestVersion: 0 },
      updatedAt: "2026-12-18T12:00:00Z",
      archivedAt: "2026-12-18T12:00:00Z",
    },
  ];

  expect(designRows(shells)).toEqual([
    {
      designId: "design-2",
      title: "Home",
      latestVersion: 0,
      updatedAt: "2026-12-18T12:00:00Z",
      threadRef: { environmentId: "local", threadId: "thread-3" },
    },
    {
      designId: "design-1",
      title: "Settings",
      latestVersion: 2,
      updatedAt: "2026-12-17T12:00:00Z",
      threadRef: { environmentId: "local", threadId: "thread-1" },
    },
  ]);
});
