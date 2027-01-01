import { Outlet, createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { ComputerUseIndicator } from "../components/ComputerUseIndicator";
import { ThreadRouteView } from "../components/ThreadRouteView";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { SidebarInset } from "../components/ui/sidebar";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { retainThreadFindForRoute } from "../components/chat/threadFindStore";
import { ThreadLinkPrompt } from "../components/promptLinks/ThreadLinkPrompt";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { useSidebarSectionNavigation } from "../hooks/useSidebarSectionNavigation";
import { isCommandPaletteOpen } from "../commandPaletteBus";
import { isChatSideShowing, readChatRouteContext } from "../shortcuts/chatRouteCommands";
import { registerCommands } from "../shortcuts/dispatcher";

/** The side switches and the Chat side's new chat, which need the hooks behind the sidebar switch. */
function SidebarSideShortcuts() {
  const router = useRouter();
  const navigateSidebarSide = useSidebarSectionNavigation();
  // oxlint-disable-next-line chatandcode/no-unreasoned-state-sync -- registers the Chat and Code side shortcuts and the Chat side's new chat with the command registry and unregisters them on unmount.
  useEffect(() => {
    const open = (side: "chat" | "code") => (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      void navigateSidebarSide(side);
    };
    return registerCommands(
      {
        "sidebar.showChat": open("chat"),
        "sidebar.showCode": open("code"),
        "chat.new": (event) => {
          if (
            !isChatSideShowing() ||
            router.state.matches.some((match) => isAppModalPage(match.pathname))
          ) {
            return false;
          }
          event.preventDefault();
          event.stopPropagation();
          void navigateSidebarSide("chat", { newChat: true });
        },
      },
      {
        when: () => !isCommandPaletteOpen(),
        context: () => ({
          ...readChatRouteContext(router),
          usagePageOpen: router.state.location.pathname === "/usage",
        }),
      },
    );
  }, [navigateSidebarSide, router]);
  return null;
}

function ChatRouteLayout() {
  // Render both routes here so draft promotion keeps the same ChatView mounted.
  const { shownTarget, modalOpen } = useShownThreadRouteTarget();
  return (
    <>
      <SidebarSideShortcuts />
      {shownTarget?.kind === "server" && !modalOpen ? (
        <ThreadLinkPrompt threadRef={shownTarget.threadRef} />
      ) : null}
      {shownTarget ? (
        <ThreadRouteView target={shownTarget} background={modalOpen} />
      ) : modalOpen ? (
        <SidebarInset className="h-dvh" />
      ) : (
        <Outlet />
      )}
      {modalOpen ? <Outlet /> : null}
      <GlobalVoiceInputIndicator hidden={modalOpen} />
      <ComputerUseIndicator hidden={modalOpen} />
    </>
  );
}

export const Route = createFileRoute("/_chat")({
  beforeLoad: async ({ context, location }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
    return { appModalPage: isAppModalPage(location.pathname) };
  },
  component: ChatRouteLayout,
  // Every match carries the whole location's params, so this layout sees the thread route's too.
  onEnter: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onStay: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onLeave: () => retainThreadFindForRoute({ modalPage: false, threadRef: null }),
});

function retainThreadFindForRouteMatch(
  modalPage: boolean,
  params: Partial<Record<"environmentId" | "threadId", string>>,
) {
  const target = resolveThreadRouteTarget(params);
  retainThreadFindForRoute({
    modalPage,
    threadRef: target?.kind === "server" ? target.threadRef : null,
  });
}
