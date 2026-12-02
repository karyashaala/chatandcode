import { useGT } from "gt-react";

import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

/** Settings → About row for the mobile app. ChatAndCode has no store listings yet. */
export function MobileAppSettingsRow() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  return (
    <SettingsRow
      {...searchableSetting("mobile-app")}
      description={gt("App Store, Google Play, and mobile beta releases are coming.")}
    />
  );
}
