import * as NodeServices from "@effect/platform-node/NodeServices";
import { CommandId, EnvironmentId, ProjectId, ThreadId } from "@cctools/contracts/baseSchemas";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import { CODEX_MODEL_SELECTION } from "../../../testkit/fixtures/shared.ts";
import * as McpToolkitSupport from "../../../testkit/McpToolkitSupport.ts";
import * as PendingUploadOwners from "../../assets/PendingUploadOwners.ts";
import { createPendingAttachmentId } from "../../attachmentStore.ts";
import * as ServerConfig from "../../config.ts";
import * as ManagedProjectFolders from "../../project/ManagedProjectFolders.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as ServerSettings from "../../serverSettings.ts";
import * as VcsProcess from "../../vcs/VcsProcess.ts";
import * as HandoffGit from "./HandoffGit.ts";
import * as HandoffImport from "./HandoffImport.ts";

it.effect("refuses Chats as a handoff destination and accepts a code project", () =>
  Effect.gen(function* () {
    const handoffs = yield* HandoffImport.HandoffImport;
    const folders = yield* ManagedProjectFolders.ManagedProjectFolders;
    const projects = yield* ProjectService.ProjectService;
    const fs = yield* FileSystem.FileSystem;
    const chats = yield* folders.ensureChatsProject;
    const code = yield* projects.create({
      commandId: CommandId.make("create-code"),
      projectId: ProjectId.make("code"),
      title: "Code",
      workspaceRoot: yield* fs.makeTempDirectoryScoped({ prefix: "t3-handoff-code-" }),
    });
    const destination = (projectId: ProjectId) =>
      handoffs.destination(
        {
          source: {
            environmentId: EnvironmentId.make("laptop"),
            threadId: ThreadId.make("thread"),
            handoffId: "handoff",
          },
          projectId,
          title: "Moved thread",
          modelSelection: CODEX_MODEL_SELECTION,
          messages: [],
        },
        "client:sender",
      );
    const failure = yield* destination(chats.projectId).pipe(Effect.flip);
    expect(failure.code).toBe("invalid_request");
    expect(failure.message).toBe(
      "Chats and code projects stay separate: a chat can't move to a project, and a thread can't move into Chats.",
    );
    expect(yield* destination(code.id)).toEqual({ projectId: code.id });
    expect(yield* destination(ProjectId.make("missing")).pipe(Effect.flip)).toMatchObject({
      code: "invalid_request",
      message: "The project was not found.",
    });
  }).pipe(Effect.provide(McpToolkitSupport.makeMcpTestBaseLayer())),
);

it.effect("checks bundle ownership before looking up the upload", () =>
  Effect.gen(function* () {
    const handoffs = yield* HandoffImport.HandoffImport;
    const owners = yield* PendingUploadOwners.PendingUploadOwners;
    const attachmentId = createPendingAttachmentId("bundle");
    yield* owners.record(attachmentId, "client:sender");

    const failure = yield* handoffs
      .applyBundle({
        projectId: ProjectId.make("project-1"),
        repoRoot: "/unused",
        handoffId: "handoff",
        uploadOwner: "client:other",
        fenced: false,
        bundle: { attachmentId, branch: null, tip: "", snapshot: "" },
      })
      .pipe(Effect.flip);

    expect(failure).toMatchObject({
      code: "invalid_request",
      message: "Only the caller that prepared a pending upload can import it.",
    });
    expect(owners.owns(attachmentId, "client:sender")).toBe(true);
  }).pipe(
    Effect.provide(
      Layer.merge(HandoffImport.layer, PendingUploadOwners.layer).pipe(
        Layer.provide(HandoffGit.layer.pipe(Layer.provide(VcsProcess.layer))),
        Layer.provide(ServerSettings.layerTest()),
        Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-handoff-import-" })),
        Layer.provide(NodeServices.layer),
      ),
    ),
  ),
);
