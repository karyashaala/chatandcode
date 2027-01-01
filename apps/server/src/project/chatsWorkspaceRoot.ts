import { normalizeProjectPathForComparison } from "@cctools/shared/path";
import type * as Path from "effect/Path";

export const CHATS_PROJECT_MOVE_REFUSAL =
  "Chats and code projects stay separate: a chat can't move to a project, and a thread can't move into Chats.";

export const chatsWorkspaceRootFor = (path: Path.Path, stateDir: string) =>
  path.resolve(stateDir, "chats");

export const isChatsWorkspaceRoot = (workspaceRoot: string, chatsRoot: string) =>
  normalizeProjectPathForComparison(workspaceRoot) === normalizeProjectPathForComparison(chatsRoot);
