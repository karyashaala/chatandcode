import { EnvironmentId, ProjectId } from "@cctools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  hasUnrepresentableProjectPathWhitespace,
  inferProjectTitleFromPath,
  resolveChatsProjectKeys,
  resolveFolderPickerInitialPath,
  resolveProjectPathForDispatch,
  resolveSideProjectRefs,
  splitSidebarThreads,
} from "./projects.ts";

it.each([
  {
    name: "missing config keeps all threads on Code",
    configs: [],
    expectedKeys: [],
    expectedChatIds: [],
    expectedCodeIds: ["local-first", "remote", "local-second"],
    preservesCodeArray: true,
  },
  {
    name: "normalized matching root classifies the Chats project",
    configs: [["environment-local", { chatsWorkspaceRoot: "/tmp/chats" }]],
    expectedKeys: ["environment-local:shared-project"],
    expectedChatIds: ["local-first", "local-second"],
    expectedCodeIds: ["remote"],
    preservesCodeArray: false,
  },
  {
    name: "identical project IDs remain scoped to their matching environment",
    configs: [
      ["environment-local", { chatsWorkspaceRoot: "/tmp/chats" }],
      ["environment-remote", { chatsWorkspaceRoot: "/other/chats" }],
    ],
    expectedKeys: ["environment-local:shared-project"],
    expectedChatIds: ["local-first", "local-second"],
    expectedCodeIds: ["remote"],
    preservesCodeArray: false,
  },
] as const)(
  "$name",
  ({ configs, expectedKeys, expectedChatIds, expectedCodeIds, preservesCodeArray }) => {
    const projects = ["environment-local", "environment-remote"].map((environmentId) => ({
      environmentId: EnvironmentId.make(environmentId),
      id: ProjectId.make("shared-project"),
      workspaceRoot: "/tmp/chats/",
    }));
    const threads = [
      { id: "local-first", environmentId: "environment-local", projectId: "shared-project" },
      { id: "remote", environmentId: "environment-remote", projectId: "shared-project" },
      { id: "local-second", environmentId: "environment-local", projectId: "shared-project" },
    ];
    const keys = resolveChatsProjectKeys(
      projects,
      new Map<string, { chatsWorkspaceRoot: string }>(configs),
    );
    const { chatThreads, codeThreads } = splitSidebarThreads(threads, keys);

    expect([...keys]).toEqual(expectedKeys);
    expect(chatThreads.map((thread) => thread.id)).toEqual(expectedChatIds);
    expect(codeThreads.map((thread) => thread.id)).toEqual(expectedCodeIds);
    if (preservesCodeArray) expect(codeThreads).toBe(threads);
  },
);

it.each([
  {
    name: "the Chat side reads the Chats projects",
    side: "chat",
    chatsProjectKeys: ["environment-local:chats"],
    scopedProjectRefs: null,
    expected: ["environment-local:chats"],
  },
  {
    name: "the Code side with no scope reads every project but Chats",
    side: "code",
    chatsProjectKeys: ["environment-local:chats"],
    scopedProjectRefs: null,
    expected: ["environment-local:app", "environment-remote:site"],
  },
  {
    name: "the Code side with a scope reads that scope",
    side: "code",
    chatsProjectKeys: ["environment-local:chats"],
    scopedProjectRefs: [["environment-remote", "site"]],
    expected: ["environment-remote:site"],
  },
  {
    name: "the Code side with no Chats project reads every project",
    side: "code",
    chatsProjectKeys: [],
    scopedProjectRefs: null,
    expected: null,
  },
] as const)("$name", ({ side, chatsProjectKeys, scopedProjectRefs, expected }) => {
  const ref = ([environmentId, projectId]: readonly [string, string]) => ({
    environmentId: EnvironmentId.make(environmentId),
    projectId: ProjectId.make(projectId),
  });
  const projects = (
    [
      ["environment-local", "chats"],
      ["environment-local", "app"],
      ["environment-remote", "site"],
    ] as const
  ).map((pair) => {
    const { environmentId, projectId } = ref(pair);
    return { environmentId, id: projectId };
  });
  const refs = resolveSideProjectRefs({
    side,
    projects,
    chatsProjectKeys: new Set(chatsProjectKeys),
    scopedProjectRefs: scopedProjectRefs === null ? null : scopedProjectRefs.map(ref),
  });

  expect(refs?.map((entry) => `${entry.environmentId}:${entry.projectId}`) ?? null).toEqual(
    expected,
  );
});

describe("resolveProjectPathForDispatch", () => {
  it("collapses dot segments in a typed absolute path so the project is not named ..", () => {
    const path = resolveProjectPathForDispatch("/home/me/code/app/..", null, "Linux");
    expect(path).toBe("/home/me/code");
    expect(inferProjectTitleFromPath(path)).toBe("code");
    expect(resolveProjectPathForDispatch("/home/me/./code/../app/", "/workspace", "Linux")).toBe(
      "/home/me/app",
    );
    expect(resolveProjectPathForDispatch("C:\\Users\\me\\app\\..", null, "Win32")).toBe(
      "C:\\Users\\me",
    );
    expect(resolveProjectPathForDispatch("//server/share/app/..", null, "win32")).toBe(
      "//server/share",
    );
    expect(inferProjectTitleFromPath("//server/share")).toBe("share");
    expect(resolveProjectPathForDispatch("///home/me/../other", null, "Linux")).toBe("/home/other");
  });
});

describe("hasUnrepresentableProjectPathWhitespace", () => {
  it("rejects paths that would lose whitespace from the final folder name", () => {
    for (const path of [
      "/workspace/demo ",
      "/workspace/demo /",
      "/workspace/demo /child/..",
      "demo /.",
    ]) {
      expect(hasUnrepresentableProjectPathWhitespace(path, "Linux"), path).toBe(true);
    }
    expect(hasUnrepresentableProjectPathWhitespace("./demo /.", "Linux", "/workspace")).toBe(true);
  });

  it("rejects Windows paths whose folder name ends in whitespace Windows keeps", () => {
    for (const path of [
      "C:\\Users\\me\\inbox\u3000",
      "C:\\Users\\me\\inbox\u3000\\",
      "C:\\Users\\me\\inbox\u3000\\child\\..",
      "inbox\u3000\\.",
      "C:\\Users\\me\\inbox \\",
    ]) {
      expect(hasUnrepresentableProjectPathWhitespace(path, "Win32"), path).toBe(true);
    }
  });

  it("allows a normal folder with a trailing slash and whitespace in a parent folder", () => {
    expect(hasUnrepresentableProjectPathWhitespace("/workspace/demo /child/", "Linux")).toBe(false);
    expect(hasUnrepresentableProjectPathWhitespace("C:\\demo\u3000\\child\\", "Win32")).toBe(false);
  });
});

describe("resolveFolderPickerInitialPath", () => {
  it.each([
    ["/workspace/demo /", "/workspace/demo "],
    ["./demo /", undefined],
  ])("keeps the space that ends the folder name in %j", (browseDirectoryPath, parentPath) => {
    expect(
      resolveFolderPickerInitialPath({
        browseDirectoryPath,
        browseParentPath: parentPath,
        currentProjectCwd: "/workspace",
        platform: "Linux",
      }),
    ).toBe("/workspace/demo ");
  });
});
