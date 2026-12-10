import { useGT } from "gt-react";

import { useClientSettings, useUpdatePrimarySettings } from "~/hooks/useSettings";

import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function PullRequestLinksOpenInAppSetting() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const openInApp = useClientSettings((settings) => settings.pullRequestLinksOpenInApp);
  const updateSettings = useUpdatePrimarySettings();

  return (
    <SettingsRow
      {...searchableSetting("pull-request-links-open-in-app")}
      description={gt`Clicking a pull request link opens it in T3 Code. Turn off to open pull request links like any other link, on your git host.`}
      resetAction={
        openInApp ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset open pull requests in T3 Code to default`}
            onClick={() => updateSettings({ pullRequestLinksOpenInApp: true })}
          />
        )
      }
      control={
        <Switch
          checked={openInApp}
          onCheckedChange={(checked) =>
            updateSettings({ pullRequestLinksOpenInApp: Boolean(checked) })
          }
          aria-label={gt`Open pull requests in T3 Code`}
        />
      }
    />
  );
}
