import { createThreadSummaryEnvironmentAtoms } from "@cctools/client-runtime/state/thread-summary";

import { connectionAtomRuntime } from "../connection/runtime";

export const threadSummaryEnvironment = createThreadSummaryEnvironmentAtoms(connectionAtomRuntime);
