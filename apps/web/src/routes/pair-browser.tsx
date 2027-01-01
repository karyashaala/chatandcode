import { createFileRoute } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { isLoopbackHostname } from "../environments/primary/target";
import { StandalonePage, StandalonePageHeader } from "../components/ui/standalone-page";

// The extension reads the token from this page's URL and rewrites the hash with its outcome.
// Nothing here may redeem or send the token.
export const Route = createFileRoute("/pair-browser")({
  component: PairBrowserRouteView,
});

const PENDING_HINT_DELAY_MS = 6_000;

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function readHash() {
  return window.location.hash;
}

function decodeErrorMessage(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

function PairBrowserRouteView() {
  const gt = useGT();
  const hash = useSyncExternalStore(subscribeToHash, readHash);

  if (hash === "#paired") {
    return (
      <StandalonePage>
        <StandalonePageHeader
          title={gt`This browser is paired`}
          description={gt`Agents can now open tabs here. You can close this tab.`}
        />
      </StandalonePage>
    );
  }

  if (hash.startsWith("#error=")) {
    return (
      <StandalonePage>
        <StandalonePageHeader
          title={gt`Could not pair this browser`}
          description={decodeErrorMessage(hash.slice("#error=".length))}
        />
      </StandalonePage>
    );
  }

  // The extension pairs on its own only with ChatAndCode on its own computer.
  const asksFirst = !isLoopbackHostname(window.location.hostname);
  return (
    <StandalonePage>
      <StandalonePageHeader
        title={gt`Pairing this browser with ChatAndCode`}
        description={
          asksFirst
            ? gt`Click the ChatAndCode icon in this browser's toolbar and choose Pair to confirm.`
            : gt`The ChatAndCode extension in this browser is finishing the pairing.`
        }
      />
      <PendingHint asksFirst={asksFirst} />
    </StandalonePage>
  );
}

function PendingHint({ asksFirst }: { readonly asksFirst: boolean }) {
  const [visible, setVisible] = useState(false);

  // oxlint-disable-next-line chatandcode/no-unreasoned-state-sync -- a timer: the hint appears only once the extension has had time to answer
  useEffect(() => {
    const timeout = window.setTimeout(() => setVisible(true), PENDING_HINT_DELAY_MS);
    return () => window.clearTimeout(timeout);
  }, []);

  if (!visible) return null;
  return (
    <p className="mt-4 text-sm text-muted-foreground">
      {asksFirst ? (
        <T>
          No ChatAndCode icon? Install the ChatAndCode extension in this browser, then click its
          icon. You do not have to reopen the link.
        </T>
      ) : (
        <T>
          Nothing happening? Install the ChatAndCode extension in this browser and this page pairs
          it, without reopening the link.
        </T>
      )}
    </p>
  );
}
