import { WRAPPED_ENABLED } from "@cctools/shared/brand";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { WrappedPage } from "../components/wrapped/WrappedPage";
import { markWrappedOpened } from "../state/wrappedNotice";

export const Route = createFileRoute("/wrapped")({
  beforeLoad: () => {
    if (!WRAPPED_ENABLED) throw redirect({ to: "/", replace: true });
  },
  onEnter: markWrappedOpened,
  component: WrappedPage,
});
