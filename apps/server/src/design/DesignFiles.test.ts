import { DesignId, ProjectId, RunId } from "@cctools/contracts/baseSchemas";
import { symlinksSupported } from "@cctools/shared/testing/symlinks";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as DesignFiles from "./DesignFiles.ts";

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files = yield* DesignFiles.DesignFiles;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "design-files-" });
  const designs = path.join(root, ".design");
  return { fs, files, root, designs, draft: path.join(designs, "demo", "draft"), path };
});

const deletionFixture = Effect.gen(function* () {
  const context = yield* fixture;
  const sql = yield* SqlClient.SqlClient;
  const projectId = ProjectId.make("project:demo");
  const designId = DesignId.make("design:demo");
  yield* sql`
    INSERT INTO projection_projects (
      project_id, title, workspace_root, scripts_json, created_at, updated_at
    ) VALUES (
      ${projectId}, 'Demo', ${context.root}, '[]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'
    )
  `;
  yield* sql`
    INSERT INTO design_records (design_id, project_id, slug, first_thread_id, created_at)
    VALUES (${designId}, ${projectId}, 'demo', 'thread:demo', '2026-01-01T00:00:00.000Z')
  `;
  yield* context.files.scaffold(context.root, "demo");
  return {
    ...context,
    markDeleted: sql`
      UPDATE design_records SET deleted_at = '2026-01-01T00:00:01.000Z' WHERE design_id = ${designId}
    `,
    deleteDesign: context.files.deleteDesign({ projectId, designId }),
  };
});

it.layer(DesignFiles.layer.pipe(Layer.provideMerge(NodeServices.layer)))("DesignFiles", (it) => {
  it.effect("refuses to delete files while the design record is live", () =>
    Effect.gen(function* () {
      const { fs, draft, path, deleteDesign } = yield* deletionFixture;
      expect((yield* Effect.flip(deleteDesign)).reason).toBe(
        "No deleted design found in this project.",
      );
      expect(yield* fs.exists(path.join(draft, "summary.md"))).toBe(true);
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
  );

  it.effect("removes the deleted design's folder", () =>
    Effect.gen(function* () {
      const { fs, root, path, designs, draft, markDeleted, deleteDesign } = yield* deletionFixture;
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        INSERT INTO projection_projects (
          project_id, title, workspace_root, scripts_json, created_at, updated_at
        ) VALUES (
          'project:other', 'Other', ${root}, '[]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'
        )
      `;
      yield* sql`
        INSERT INTO design_records (design_id, project_id, slug, first_thread_id, created_at)
        VALUES ('design:other', 'project:other', 'demo', 'thread:other', '2026-01-01T00:00:00.000Z')
      `;
      yield* markDeleted;
      expect((yield* Effect.flip(deleteDesign)).reason).toBe(
        "Another design uses this folder, so its files were kept.",
      );
      expect(yield* fs.exists(path.join(draft, "summary.md"))).toBe(true);

      yield* sql`
        UPDATE design_records SET deleted_at = '2026-01-01T00:00:02.000Z' WHERE design_id = 'design:other'
      `;
      yield* deleteDesign;
      expect((yield* fs.readDirectory(designs)).sort()).toEqual([".gitignore", "README.md"]);
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
  );

  it.effect.skipIf(!symlinksSupported)("removes the link and keeps its external target", () =>
    Effect.gen(function* () {
      const { fs, path, designs, draft, markDeleted, deleteDesign } = yield* deletionFixture;
      const outside = yield* fs.makeTempDirectoryScoped({ prefix: "outside-design-" });
      const target = path.join(outside, "keep.txt");
      yield* fs.writeFileString(target, "keep");
      yield* fs.symlink(outside, path.join(draft, "linked"));
      yield* markDeleted;
      yield* deleteDesign;
      expect(yield* fs.exists(path.join(designs, "demo"))).toBe(false);
      expect(yield* fs.readFileString(target)).toBe("keep");
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
  );

  it.effect.skipIf(!symlinksSupported)("skips links inside the published draft", () =>
    Effect.gen(function* () {
      const { fs, files, root, designs, draft, path } = yield* fixture;
      yield* files.scaffold(root, "demo");
      yield* fs.writeFileString(path.join(draft, "index.html"), "page");
      yield* fs.symlink(path.join(designs, "README.md"), path.join(draft, "linked.html"));
      yield* files.publish({
        root,
        slug: "demo",
        runId: RunId.make("run:links"),
        version: 1,
        latestHash: null,
      });
      expect((yield* fs.readDirectory(path.join(designs, "demo", "v1"))).sort()).toEqual([
        "index.html",
        "summary.md",
      ]);
    }),
  );

  it.effect("leaves no version or staging folder for a draft of 1,001 files", () =>
    Effect.gen(function* () {
      const { fs, files, root, designs, draft, path } = yield* fixture;
      yield* files.scaffold(root, "demo");
      yield* fs.writeFileString(path.join(draft, "index.html"), "page");
      yield* Effect.forEach(
        Array.from({ length: 999 }, (_, i) => i),
        (i) => fs.writeFileString(path.join(draft, `${i}.txt`), ""),
        { concurrency: 16, discard: true },
      );
      expect(
        yield* files.publish({
          root,
          slug: "demo",
          runId: RunId.make("run:large"),
          version: 1,
          latestHash: null,
        }),
      ).toBeUndefined();
      expect(yield* fs.readDirectory(path.join(designs, "demo"))).toEqual(["draft"]);
    }),
  );

  it.effect("writes the ignore file, preview rules and starter summary on first scaffold", () =>
    Effect.gen(function* () {
      const { fs, files, root, designs, draft, path } = yield* fixture;
      yield* files.scaffold(root, "demo");
      expect(yield* fs.readFileString(path.join(designs, ".gitignore"))).toBe("*\n");
      const rules = yield* fs.readFileString(path.join(designs, "README.md"));
      expect(rules).toContain("<!-- ChatAndCode design rules v1 -->");
      expect(rules).toContain(".html");
      expect(rules).toContain(".svg");
      expect(yield* fs.readFileString(path.join(draft, "summary.md"))).toBe(
        "## What the user wants\n\n## Decisions\n\n## Open questions\n",
      );
    }),
  );

  it.effect("leaves a deleted ignore file alone and upgrades an older README", () =>
    Effect.gen(function* () {
      const { fs, files, root, designs, path } = yield* fixture;
      yield* files.scaffold(root, "demo");
      const ignore = path.join(designs, ".gitignore");
      const readme = path.join(designs, "README.md");
      yield* fs.remove(ignore);
      yield* fs.writeFileString(readme, "<!-- ChatAndCode design rules v0 -->\nOld rules");
      yield* files.scaffold(root, "other");
      expect(yield* fs.exists(ignore)).toBe(false);
      expect(yield* fs.readFileString(readme)).toContain("<!-- ChatAndCode design rules v1 -->");
    }),
  );

  it.effect.skipIf(!symlinksSupported)("refuses a link at .design or at the slug folder", () =>
    Effect.gen(function* () {
      const { fs, files, root, designs, path } = yield* fixture;
      const target = path.join(root, "other");
      yield* fs.makeDirectory(target);
      yield* fs.symlink(target, designs);
      expect((yield* files.scaffold(root, "demo").pipe(Effect.flip)).reason).toMatch(
        /symbolic link/,
      );
      yield* fs.remove(designs);
      yield* fs.makeDirectory(designs);
      yield* fs.symlink(target, path.join(designs, "demo"));
      expect((yield* files.scaffold(root, "demo").pipe(Effect.flip)).reason).toMatch(
        /symbolic link/,
      );
      expect(yield* fs.readDirectory(target)).toEqual([]);
    }),
  );

  it.effect("reuses only an unchanged starter with nothing else in the draft", () =>
    Effect.gen(function* () {
      const { fs, files, root, draft, path } = yield* fixture;
      expect(yield* files.slugAvailable(root, "demo")).toBe(true);
      yield* files.scaffold(root, "demo");
      expect(yield* files.slugAvailable(root, "demo")).toBe(true);
      const page = path.join(draft, "index.html");
      yield* fs.writeFileString(page, "Work in progress");
      expect(yield* files.slugAvailable(root, "demo")).toBe(false);
      yield* fs.remove(page);
      yield* fs.writeFileString(path.join(draft, "summary.md"), "A decision");
      expect(yield* files.slugAvailable(root, "demo")).toBe(false);
    }),
  );
});
