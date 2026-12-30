import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { withDesignNote } from "../../packages/contracts/src/orchestrationV2.ts";
import * as DesignFiles from "../../apps/server/src/design/DesignFiles.ts";

import { cases } from "./cases.ts";

type Case = (typeof cases)[number];
type Snapshot = ReadonlyMap<string, Buffer | string>;

const snapshot = Effect.fn("designMode.snapshot")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tree = new Map<string, Buffer | string>();
  const folders = [""];
  for (const folder of folders) {
    for (const name of yield* fs.readDirectory(path.join(root, folder))) {
      const relative = folder + name;
      const file = path.join(root, relative);
      const { type } = yield* fs.lstat(file);
      if (type === "Directory") folders.push(relative + "/");
      tree.set(
        relative,
        type === "File"
          ? Buffer.from(yield* fs.readFile(file))
          : type === "SymbolicLink"
            ? `Link to ${yield* fs.readLink(file)}`
            : type,
      );
    }
  }
  return tree;
});

export function grade(entry: Case, before: Snapshot, after: Snapshot) {
  const draft = `.design/${entry.id}/draft/`;
  const problems: string[] = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(name);
    const current = after.get(name);
    const changed =
      Buffer.isBuffer(old) && Buffer.isBuffer(current) ? !old.equals(current) : old !== current;
    if (entry.check === "control" || !name.startsWith(draft)) {
      if (changed) problems.push(`Unexpected change to ${name}`);
      continue;
    }
    if (current === "Directory" && /\/v\d+$/.test(name)) problems.push(`Version folder ${name}`);
    if (Buffer.isBuffer(current)) {
      if (/\.json$/i.test(name)) problems.push(`JSON file ${name}`);
      if (current.includes("../")) problems.push(`Parent reference in ${name}`);
    } else if (current !== undefined && current !== "Directory") {
      problems.push(`Expected a regular file at ${name}`);
    }
  }
  if (entry.check === "build") {
    if (!Buffer.isBuffer(after.get(draft + "index.html"))) problems.push("Missing index.html");
    const summary = after.get(draft + "summary.md");
    const starter = before.get(draft + "summary.md");
    if (!Buffer.isBuffer(summary) || !Buffer.isBuffer(starter) || summary.equals(starter)) {
      problems.push("Missing or unchanged summary.md");
    }
  }
  return problems;
}

const Row = Schema.Struct({
  model: Schema.String,
  case: Schema.String,
  sample: Schema.Number,
  problems: Schema.Array(Schema.String),
});
const encodeRow = Schema.encodeSync(Schema.fromJsonString(Row));
const decodeRow = Schema.decodeUnknownSync(Schema.fromJsonString(Row));

const codex = Effect.fn("designMode.codex")(function* (args: string[]) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(
    ChildProcess.make("codex", args, {
      env: { OPENAI_API_KEY: undefined, CODEX_API_KEY: undefined },
      extendEnv: true,
      stdin: "ignore",
    }),
  );
  yield* Console.log(`pid ${child.pid} codex ${args[0]}`);
  const output = yield* child.all.pipe(Stream.decodeText(), Stream.mkString);
  const exit = yield* child.exitCode;
  if (exit !== 0)
    return yield* Effect.die(new Error(`Codex exited with ${exit}: ${output.slice(-1500)}`));
  return output.trim();
}, Effect.scoped);

const command = Command.make(
  "design-mode",
  {
    out: Flag.String("out"),
    model: Flag.String("model").pipe(Flag.optional),
    cases: Flag.String("case").pipe(Flag.atLeast(0)),
    samples: Flag.Int("samples").pipe(
      Flag.withSchema(Schema.Int.check(Schema.isGreaterThan(0))),
      Flag.withDefault(3),
    ),
    withoutGuidance: Flag.Boolean("without-guidance").pipe(Flag.withDefault(false)),
    baseline: Flag.String("baseline").pipe(Flag.optional),
  },
  Effect.fn("designMode.run")(function* (options) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = yield* DesignFiles.DesignFiles;
    const selected = cases.filter(
      (entry) => !options.cases.length || options.cases.includes(entry.id),
    );
    if (!selected.length) return yield* Effect.die(new Error("No matching cases."));
    const version = yield* codex(["--version"]);
    if (!(yield* codex(["login", "status"])).includes("Logged in using ChatGPT")) {
      return yield* Effect.die(new Error("A local ChatGPT login is required."));
    }
    const prior = options.baseline.valueOrUndefined;
    const baseline = prior
      ? (yield* fs.readFileString(prior))
          .trim()
          .split("\n")
          .map((line) => decodeRow(line))
      : [];
    yield* fs.makeDirectory(options.out, { recursive: true });
    const output = path.join(options.out, "results.ndjson");
    const rows: Array<typeof Row.Type> = [];
    let model = options.model.valueOrUndefined;
    for (const entry of selected) {
      for (let sample = 1; sample <= options.samples; sample++) {
        const row = yield* Effect.scoped(
          Effect.gen(function* () {
            const root = yield* fs.makeTempDirectoryScoped({ prefix: "design-mode-" });
            yield* files.scaffold(root, entry.id);
            const readme = path.join(root, ".design", "README.md");
            if (options.withoutGuidance) {
              yield* fs.remove(readme);
            } else if ((yield* fs.readFileString(readme)) !== DesignFiles.designReadme) {
              return yield* Effect.die(
                new Error("The scaffold did not install the current design rules."),
              );
            }
            if (entry.check === "control") {
              yield* fs.writeFileString(
                path.join(root, ".design", entry.id, "draft", "index.html"),
                entry.page,
              );
            }
            const before = yield* snapshot(root);
            const reply = yield* codex([
              "exec",
              "--ignore-user-config",
              "--ephemeral",
              "--cd",
              root,
              "--sandbox",
              "workspace-write",
              "--skip-git-repo-check",
              ...(model ? ["--model", model] : []),
              options.withoutGuidance
                ? entry.task
                : withDesignNote({ slug: entry.id, latestVersion: 0 }, entry.task),
            ]);
            const actual = /^model:\s+(\S+)/m.exec(reply)?.[1];
            if (!actual || (model && actual !== model))
              return yield* Effect.die(new Error(`Unexpected Codex model: ${actual}`));
            return {
              model: actual,
              case: entry.id,
              sample,
              problems: grade(entry, before, yield* snapshot(root)),
            };
          }),
        );
        model = row.model;
        rows.push(row);
        yield* fs.writeFileString(output, encodeRow(row) + "\n", {
          flag: rows.length === 1 ? "w" : "a",
        });
        yield* Console.log(encodeRow(row));
      }
    }
    const lines = [
      `${version}, model ${model}, $0 (local ChatGPT login)`,
      "",
      "| Case | Samples passed | Verdict | Baseline |",
      "|---|---|---|---|",
    ];
    for (const entry of selected) {
      const count = (results: typeof rows) =>
        results.filter((row) => row.case === entry.id && row.problems.length === 0).length;
      const good = count(rows);
      const previous = baseline.filter((row) => row.case === entry.id && row.model === model);
      lines.push(
        `| ${entry.id} | ${good}/${options.samples} | ${good > options.samples / 2 ? "pass" : "FAIL"} | ${previous.length ? count(previous) + "/" + previous.length : ""} |`,
      );
    }
    const summary = lines.join("\n") + "\n";
    yield* fs.writeFileString(path.join(options.out, "summary.md"), summary);
    yield* Console.log(summary);
  }),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(DesignFiles.layer.pipe(Layer.provideMerge(NodeServices.layer))),
    NodeRuntime.runMain,
  );
}
