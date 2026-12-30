// oxlint-disable effecttsgo/node-builtin-import -- Incremental SHA-256 and non-recursive unlink/rmdir need Node.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";

import type { DesignId, ProjectId, RunId } from "@cctools/contracts/baseSchemas";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import { PREVIEW_ASSET_EXTENSIONS } from "../assets/AssetAccess.ts";
import { openMediaFile } from "../assets/MediaFile.ts";
import { isWithinRoot } from "../workspace/KnownWorkspaces.ts";
import { isInGitFolder } from "../workspace/WorkspaceFileSystem.ts";

const readmeVersion = 1;
export const designReadme = [
  `<!-- ChatAndCode design rules v${readmeVersion} -->`,
  "# Design drafts",
  "",
  "Edit only `.design/<slug>/draft/` for the design named in the message. Never edit files outside `.design/`.",
  "Read `draft/summary.md` first. Rewrite it in every turn that changes the draft.",
  "Start the page at `draft/index.html`. Keep every image, style and script inside the draft.",
  "Use no `../` paths or dot-named folders.",
  `Use only the file types the preview serves (${[...PREVIEW_ASSET_EXTENSIONS].join(", ")}).`,
  "Put data in a `.js` file, never in `.json`.",
  "Never create `v<N>/` folders. ChatAndCode numbers versions.",
  "",
].join("\n");

const linkReason = "Refusing a symbolic link in the design path.";
const maxVersionBytes = 100_000_000;
const starter = "## What the user wants\n\n## Decisions\n\n## Open questions\n";

export class DesignFilesError extends Schema.TaggedError<DesignFilesError>()("DesignFilesError", {
  reason: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message() {
    return this.reason;
  }
}

const publishKey = (runId: RunId) =>
  `.publish-${NodeCrypto.createHash("sha256").update(runId).digest("hex")}`;

export class DesignFiles extends Context.Service<
  DesignFiles,
  {
    readonly slugAvailable: (
      root: string,
      slug: string,
    ) => Effect.Effect<boolean, DesignFilesError>;
    readonly scaffold: (root: string, slug: string) => Effect.Effect<void, DesignFilesError>;
    readonly deleteDesign: (input: {
      readonly projectId: ProjectId;
      readonly designId: DesignId;
    }) => Effect.Effect<void, DesignFilesError, SqlClient.SqlClient>;
    readonly finishPublish: (
      root: string,
      slug: string,
      runId: RunId,
    ) => Effect.Effect<void, DesignFilesError>;
    readonly publish: (input: {
      readonly root: string;
      readonly slug: string;
      readonly runId: RunId;
      readonly version: number;
      readonly latestHash: string | null;
    }) => Effect.Effect<string | undefined, DesignFilesError>;
  }
>()("chatandcode/design/DesignFiles") {}

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const entry = Effect.fn("DesignFiles.entry")(function* (file: string) {
    return yield* fs.lstat(file).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.undefined,
      ),
    );
  });

  const entryType = Effect.fn("DesignFiles.entryType")(function* (file: string) {
    const info = yield* entry(file);
    if (info?.type === "SymbolicLink") {
      return yield* new DesignFilesError({ reason: linkReason });
    }
    return info?.type;
  });

  const requireDirectories = Effect.fn("DesignFiles.requireDirectories")(function* (
    ...folders: string[]
  ) {
    for (const folder of folders) {
      if ((yield* entryType(folder)) !== "Directory") {
        return yield* new DesignFilesError({ reason: "Invalid design directory." });
      }
    }
  });

  const containsOnly = Effect.fn("DesignFiles.containsOnly")(function* (
    folder: string,
    name: string,
  ) {
    const entries = yield* fs.readDirectory(folder);
    return entries.length === 1 && entries[0] === name;
  });

  const pathsFor = Effect.fn("DesignFiles.pathsFor")(function* (root: string, slug: string) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return yield* new DesignFilesError({ reason: "Invalid design slug." });
    }
    const workspace = yield* fs.realPath(path.resolve(root));
    const designs = path.join(workspace, ".design");
    const folder = path.join(designs, slug);
    const draft = path.join(folder, "draft");
    const summary = path.join(draft, "summary.md");
    const designsType = yield* entryType(designs);
    if (!isWithinRoot(path, summary, workspace) || (designsType && designsType !== "Directory")) {
      return yield* new DesignFilesError({ reason: "Invalid .design directory." });
    }
    return { designs, folder, draft, summary, createDesigns: !designsType };
  });

  const inspect = Effect.fn("DesignFiles.inspect")(
    function* (root: string, slug: string) {
      const paths = yield* pathsFor(root, slug);
      const { folder, draft, summary } = paths;
      const folderType = (yield* entry(folder))?.type;
      if (!folderType) return { ...paths, state: "missing" };
      if (folderType === "SymbolicLink") return { ...paths, state: "link" };
      if (folderType !== "Directory" || !(yield* containsOnly(folder, "draft"))) {
        return { ...paths, state: "occupied" };
      }
      const draftType = (yield* entry(draft))?.type;
      if (draftType === "SymbolicLink") return { ...paths, state: "link" };
      if (draftType !== "Directory" || !(yield* containsOnly(draft, "summary.md"))) {
        return { ...paths, state: "occupied" };
      }
      const info = yield* entry(summary);
      if (info?.type === "SymbolicLink") return { ...paths, state: "link" };
      const unchanged =
        info?.type === "File" &&
        Number(info.size) === Buffer.byteLength(starter) &&
        Buffer.from(yield* fs.readFile(summary)).equals(Buffer.from(starter));
      return { ...paths, state: unchanged ? "starter" : "occupied" };
    },
    Effect.catchTags({
      PlatformError: (cause) =>
        Effect.fail(new DesignFilesError({ reason: "Cannot inspect design folder.", cause })),
    }),
  );

  const slugAvailable = Effect.fn("DesignFiles.slugAvailable")(function* (
    root: string,
    slug: string,
  ) {
    const { state } = yield* inspect(root, slug);
    return state === "missing" || state === "starter";
  });

  const requireOutsideGit = Effect.fn("DesignFiles.requireOutsideGit")(function* (file: string) {
    if (
      yield* Effect.tryPromise({
        try: () => isInGitFolder(path, file),
        catch: (cause) =>
          new DesignFilesError({
            reason: "Cannot check the design path for Git metadata.",
            cause,
          }),
      })
    ) {
      return yield* new DesignFilesError({ reason: "Cannot create designs inside Git metadata." });
    }
  });

  const scaffold = Effect.fn("DesignFiles.scaffold")(
    function* (root: string, slug: string) {
      const { designs, folder, draft, summary, createDesigns, state } = yield* inspect(root, slug);
      const occupiedReason = "The design folder is occupied.";
      if (state === "link" || state === "occupied") {
        return yield* new DesignFilesError({
          reason: state === "link" ? linkReason : occupiedReason,
        });
      }
      yield* requireOutsideGit(summary);
      if (createDesigns) {
        yield* fs.makeDirectory(designs);
        yield* requireDirectories(designs);
        yield* fs.writeFileString(path.join(designs, ".gitignore"), "*\n", { flag: "wx" });
      }

      const readme = path.join(designs, "README.md");
      const readmeState = Effect.gen(function* () {
        yield* requireDirectories(designs);
        const type = yield* entryType(readme);
        if (type === undefined) return "missing";
        if (type !== "File") {
          return yield* new DesignFilesError({
            reason: "Expected .design/README.md to be a file.",
          });
        }
        const version = /^<!-- ChatAndCode design rules v(\d+) -->\r?(?:\n|$)/.exec(
          yield* fs.readFileString(readme),
        );
        return !version || Number(version[1]) < readmeVersion ? "older" : "current";
      });
      const initial = yield* readmeState;
      if (initial === "missing") {
        yield* requireDirectories(designs);
        yield* fs.writeFileString(readme, designReadme, { flag: "wx" });
      } else if (initial === "older") {
        const updated = `${readme}.${yield* Random.nextInt}.tmp`;
        const removeUpdated = Effect.ignore(
          Effect.andThen(requireDirectories(designs), fs.remove(updated)),
        );
        yield* requireDirectories(designs);
        yield* Effect.acquireUseRelease(
          fs.open(updated, { flag: "wx" }).pipe(
            Effect.flatMap((file) =>
              file.writeAll(Buffer.from(designReadme)).pipe(Effect.tapError(() => removeUpdated)),
            ),
            Effect.scoped,
          ),
          () =>
            Effect.gen(function* () {
              const latest = yield* readmeState;
              if (latest === "current") return false;
              yield* requireDirectories(designs);
              if (latest === "missing") {
                yield* fs.link(updated, readme).pipe(
                  Effect.catchIf(
                    (error) => error.reason._tag === "AlreadyExists",
                    () => Effect.void,
                  ),
                );
                return false;
              }
              yield* fs.rename(updated, readme);
              return true;
            }),
          (_, exit) => (exit._tag === "Success" && exit.value ? Effect.void : removeUpdated),
        );
      }
      if (state === "missing") {
        yield* requireDirectories(designs);
        yield* fs.makeDirectory(folder);
        yield* requireDirectories(designs, folder);
        yield* fs.makeDirectory(draft);
        yield* requireDirectories(designs, folder, draft);
        yield* fs.writeFileString(summary, starter, { flag: "wx" });
      } else {
        const current = (yield* inspect(root, slug)).state;
        if (current === "missing") {
          return yield* new DesignFilesError({ reason: "The design folder is missing." });
        }
        if (current !== "starter") {
          return yield* new DesignFilesError({
            reason: current === "link" ? linkReason : occupiedReason,
          });
        }
      }
    },
    Effect.catchTags({
      PlatformError: (cause) =>
        Effect.fail(new DesignFilesError({ reason: "Cannot create design files.", cause })),
    }),
  );

  const deleteDesign: DesignFiles["Service"]["deleteDesign"] = Effect.fn(
    "DesignFiles.deleteDesign",
  )(
    function* ({ projectId, designId }) {
      const sql = yield* SqlClient.SqlClient;
      const [record] = yield* sql<{ readonly root: string; readonly slug: string }>`
        SELECT p.workspace_root AS root, d.slug
        FROM design_records d
        JOIN projection_projects p ON p.project_id = d.project_id AND p.deleted_at IS NULL
        WHERE d.project_id = ${projectId} AND d.design_id = ${designId} AND d.deleted_at IS NOT NULL
      `.pipe(
        Effect.mapError(
          (cause) => new DesignFilesError({ reason: "Cannot read design record.", cause }),
        ),
      );
      if (!record) {
        return yield* new DesignFilesError({ reason: "No deleted design found in this project." });
      }

      // Check identity in the removal loop without a tracing span or realpath walk per file.
      const checkIdentity = Effect.fnUntraced(function* (
        directory: string,
        before: FileSystem.File.Info,
      ) {
        const current = yield* fs.lstat(directory);
        if (
          current.type !== "Directory" ||
          current.dev !== before.dev ||
          current.ino.valueOrUndefined !== before.ino.valueOrUndefined
        ) {
          return yield* new DesignFilesError({
            reason: "Design directory changed during deletion.",
          });
        }
      });
      const root = path.resolve(record.root);
      const workspace = yield* fs
        .stat(root)
        .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.undefined));
      if (!workspace) return;

      const liveDesigns = yield* sql<{ readonly root: string }>`
        SELECT p.workspace_root AS root
        FROM design_records d
        JOIN projection_projects p ON p.project_id = d.project_id AND p.deleted_at IS NULL
        WHERE d.slug = ${record.slug} AND d.deleted_at IS NULL
          AND NOT (d.project_id = ${projectId} AND d.design_id = ${designId})
      `.pipe(
        Effect.mapError(
          (cause) => new DesignFilesError({ reason: "Cannot read design record.", cause }),
        ),
      );
      const ino = workspace.ino.valueOrUndefined;
      for (const liveDesign of liveDesigns) {
        const otherRoot = path.resolve(liveDesign.root);
        const other = yield* fs
          .stat(otherRoot)
          .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.undefined));
        if (!other) continue;
        const otherIno = other.ino.valueOrUndefined;
        const sameWorkspace =
          ino && otherIno
            ? workspace.dev === other.dev && ino === otherIno
            : (yield* fs.realPath(root)) === (yield* fs.realPath(otherRoot));
        if (sameWorkspace) {
          return yield* new DesignFilesError({
            reason: "Another design uses this folder, so its files were kept.",
          });
        }
      }

      const { designs, folder, createDesigns } = yield* pathsFor(root, record.slug);
      if (createDesigns) return;
      yield* checkIdentity(path.dirname(designs), workspace);
      const design = yield* entry(folder);
      if (!design) return;
      const reason = design.type === "SymbolicLink" ? linkReason : "Invalid design directory.";
      if (design.type !== "Directory") return yield* new DesignFilesError({ reason });

      const checkDirectory = Effect.fn("DesignFiles.checkDirectory")(function* (directory: string) {
        if ((yield* fs.realPath(directory)) !== directory) {
          return yield* new DesignFilesError({ reason: linkReason });
        }
        // isInGitFolder starts at the parent of its argument, including for empty directories.
        yield* requireOutsideGit(path.join(directory, "HEAD"));
      });
      const directories = [{ directory: folder, before: design, files: new Array<string>() }];
      for (const { directory, before, files } of directories) {
        const names = yield* checkIdentity(directory, before).pipe(
          Effect.andThen(checkDirectory(directory)),
          Effect.andThen(fs.readDirectory(directory)),
          Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])),
        );
        for (const name of names) {
          const child = path.join(directory, name);
          if (/^(?:\.GIT|GIT~1)/.test(name.toUpperCase())) yield* requireOutsideGit(child);
          const info = yield* entry(child);
          if (info?.type === "Directory")
            directories.push({ directory: child, before: info, files: [] });
          else if (info) files.push(child);
        }
      }
      const ignoreMissing = (cause: NodeJS.ErrnoException) => {
        if (cause.code !== "ENOENT") throw cause;
      };
      // Even non-recursive fs.rm can enter rimraf if the entry changes after validation.
      for (const { directory, before, files } of directories.reverse()) {
        yield* Effect.gen(function* () {
          yield* checkDirectory(directory);
          for (const file of files) {
            yield* checkIdentity(directory, before);
            yield* Effect.tryPromise({
              try: () => NodeFSP.unlink(file).catch(ignoreMissing),
              catch: (cause) =>
                new DesignFilesError({ reason: "Cannot delete design file.", cause }),
            });
          }
          yield* checkIdentity(directory, before);
          yield* Effect.tryPromise({
            try: () => NodeFSP.rmdir(directory).catch(ignoreMissing),
            catch: (cause) =>
              new DesignFilesError({ reason: "Cannot delete design directory.", cause }),
          });
        }).pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.void));
      }
    },
    Effect.catchTags({
      PlatformError: (cause) =>
        Effect.fail(new DesignFilesError({ reason: "Cannot delete design files.", cause })),
    }),
  );

  const readFile = Effect.fn("DesignFiles.readFile")(function* (file: string, limit: number) {
    const opened = yield* openMediaFile(file);
    if (!opened) {
      return yield* new DesignFilesError({ reason: "Design file changed while publishing." });
    }
    if (opened.info.size > BigInt(limit)) return undefined;
    return yield* Effect.tryPromise({
      try: () => opened.handle.readFile(),
      catch: (cause) => new DesignFilesError({ reason: "Cannot read design file.", cause }),
    });
  }, Effect.scoped);

  const snapshot = Effect.fn("DesignFiles.snapshot")(function* (source: string, copyTo?: string) {
    const label = copyTo ? "Design draft" : "Unrecorded design version";
    const files: string[] = [];
    const directories = [""];
    let size = 0;
    while (directories.length) {
      const prefix = directories.pop()!;
      const directory = path.join(source, prefix);
      yield* requireDirectories(directory);
      yield* requireOutsideGit(path.join(directory, "index.html"));
      for (const name of yield* fs.readDirectory(directory)) {
        const relative = prefix ? `${prefix}/${name}` : name;
        const info = yield* entry(path.join(source, relative));
        if (info?.type === "Directory") {
          directories.push(relative);
        } else if (info?.type === "File") {
          size += Number(info.size);
          files.push(relative);
          if (files.length > 1_000 || size > maxVersionBytes) {
            yield* Effect.logWarning(`${label} exceeds 1,000 files or 100 MB.`);
            return undefined;
          }
        }
      }
    }
    if (!files.includes("index.html")) {
      yield* Effect.logWarning(`${label} has no index.html.`);
      return undefined;
    }

    const hash = NodeCrypto.createHash("sha256");
    let copied = 0;
    for (const relative of files.sort()) {
      const file = path.join(source, relative);
      yield* requireOutsideGit(file);
      const bytes = yield* readFile(file, maxVersionBytes - copied);
      if (!bytes || bytes.length > maxVersionBytes - copied) {
        yield* Effect.logWarning(`${label} exceeds 100 MB.`);
        return undefined;
      }
      copied += bytes.length;
      if (copyTo) {
        const target = path.join(copyTo, relative);
        yield* requireDirectories(copyTo);
        // Recursive mkdir could recreate the design if deletion races this copy.
        let parent = copyTo;
        for (const segment of relative.split("/").slice(0, -1)) {
          parent = path.join(parent, segment);
          if ((yield* entryType(parent)) !== "Directory") yield* fs.makeDirectory(parent);
        }
        if ((yield* fs.realPath(parent)) !== parent) {
          return yield* new DesignFilesError({ reason: linkReason });
        }
        yield* fs.writeFile(target, bytes, { flag: "wx" });
      }
      // Frame both lengths so file boundaries cannot be mistaken for path or content bytes.
      hash
        .update(`${Buffer.byteLength(relative)}:${bytes.length}:`)
        .update(relative)
        .update(bytes);
    }
    return hash.digest("hex");
  });

  const removeStaging = Effect.fn("DesignFiles.removeStaging")(function* (
    designs: string,
    folder: string,
    staging: string,
  ) {
    yield* requireDirectories(designs, folder);
    if ((yield* entryType(staging)) === "Directory") {
      yield* fs.remove(staging, { recursive: true, force: true });
    }
  });

  const finishPublish = Effect.fn("DesignFiles.finishPublish")(
    function* (root: string, slug: string, runId: RunId) {
      const { designs, folder, createDesigns } = yield* pathsFor(root, slug);
      if (createDesigns || (yield* entryType(folder)) === undefined) return;
      const staging = path.join(folder, publishKey(runId));
      yield* removeStaging(designs, folder, staging);
      yield* fs.remove(`${staging}.sha256`, { force: true });
    },
    Effect.catchTags({
      PlatformError: (cause) =>
        cause.reason._tag === "NotFound"
          ? Effect.void
          : Effect.fail(
              new DesignFilesError({ reason: "Cannot clear design publication files.", cause }),
            ),
    }),
  );

  const publish: DesignFiles["Service"]["publish"] = Effect.fn("DesignFiles.publish")(
    function* ({ root, slug, runId, version, latestHash }) {
      const { designs, folder, draft } = yield* pathsFor(root, slug);
      const target = path.join(folder, `v${version}`);
      yield* requireDirectories(designs, folder);
      yield* requireOutsideGit(target);
      const staging = path.join(folder, publishKey(runId));
      const marker = `${staging}.sha256`;
      // A previous run can exhaust its dispatch attempts after rename and release the lane.
      const pending = (yield* entryType(marker)) === "File";
      const existing = (yield* entry(target))?.type;
      if (existing === "Directory" && pending) {
        const hash = yield* snapshot(target);
        if (hash && (yield* readFile(marker, hash.length))?.toString() === hash) return hash;
      }
      if (pending) yield* fs.remove(marker);
      const cleanup = removeStaging(designs, folder, staging);
      yield* cleanup;
      if ((yield* entryType(draft)) !== "Directory") {
        yield* Effect.logWarning("Design draft has no index.html.");
        return undefined;
      }
      return yield* Effect.acquireUseRelease(
        fs.makeDirectory(staging),
        () =>
          Effect.gen(function* () {
            const hash = yield* snapshot(draft, staging);
            if (hash === undefined || hash === latestHash) return undefined;
            yield* requireDirectories(designs, folder, staging);
            if (existing !== undefined && (yield* entry(target))?.type === existing) {
              const saved = `v${version}.unrecorded-${yield* Random.nextInt}`;
              const backup = path.join(folder, saved);
              if ((yield* entry(backup)) !== undefined) {
                return yield* new DesignFilesError({ reason: "Design backup already exists." });
              }
              yield* fs.rename(target, backup);
              yield* Effect.logWarning("Preserved a conflicting unrecorded design version.", {
                saved,
              });
            }
            yield* requireDirectories(designs, folder, staging);
            if ((yield* entryType(target)) !== undefined) {
              return yield* new DesignFilesError({ reason: "Design version already exists." });
            }
            yield* fs.writeFileString(marker, hash, { flag: "wx" });
            yield* fs.rename(staging, target);
            return hash;
          }),
        (_, exit) => (exit._tag === "Success" && exit.value ? Effect.void : cleanup),
      );
    },
    Effect.catchTags({
      MediaFileOpenError: (cause) =>
        Effect.fail(new DesignFilesError({ reason: "Cannot open design file.", cause })),
      PlatformError: (cause) =>
        Effect.fail(new DesignFilesError({ reason: "Cannot publish design files.", cause })),
    }),
  );

  return DesignFiles.of({ slugAvailable, scaffold, deleteDesign, publish, finishPublish });
});

export const layer = Layer.effect(DesignFiles, make);
