import * as HomeProjectScopes from "@cctools/client-runtime/state/home-project-scopes";
import { isChatsProject } from "@cctools/client-runtime/state/projects";
import type { EnvironmentProject } from "@cctools/client-runtime/state/shell";
import type { EnvironmentId, SidebarProjectGroupingMode } from "@cctools/contracts";

import { m, type MessageResolver } from "../../i18n/messages";

export {
  findHomeProjectScope,
  homeProjectIconFallbacksByKey,
  resolveHomeProjectFilterScope,
  sortHomeProjectScopes,
  type HomeProjectScope,
  type HomeProjectSortOrder,
} from "@cctools/client-runtime/state/home-project-scopes";

export function buildHomeProjectScopes(
  input: {
    readonly projects: ReadonlyArray<EnvironmentProject>;
    readonly environmentId: EnvironmentId | null;
    readonly projectGroupingMode: SidebarProjectGroupingMode;
    /** Each environment's `ServerConfig.chatsWorkspaceRoot`. Given, the Chats
        project is left out: its threads live on Home's Chat tab. */
    readonly chatsWorkspaceRoots?: ReadonlyMap<EnvironmentId, string | undefined>;
  },
  resolve: MessageResolver = m,
): ReadonlyArray<HomeProjectScopes.HomeProjectScope> {
  return HomeProjectScopes.buildHomeProjectScopes(
    {
      projects: input.projects.filter(
        (project) =>
          !isChatsProject(project, input.chatsWorkspaceRoots?.get(project.environmentId)),
      ),
      environmentId: input.environmentId,
      projectGroupingMode: input.projectGroupingMode,
    },
    resolve,
  );
}
