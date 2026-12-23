import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import {
  hasDesktopNotifications,
  hasNotificationSound,
  NOTIFICATION_MODE_LABELS,
  unlockNotificationAudio,
} from "../../threadNotifications";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsSelect } from "./SettingsSelect";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const NOTIFICATION_MODES = ["off", "notifications", "sound", "notifications-and-sound"] as const;

export function NotificationSettings() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const mode = useScopedSettings((settings) => settings.notificationMode);
  const updateSettings = useUpdateScopedSettings();
  const [permissionMessage, setPermissionMessage] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);

  return (
    <SettingsRow
      {...searchableSetting("thread-notifications")}
      description={
        permissionMessage ??
        gt`From your system, when a thread finishes, fails or needs you. Only on this device, while z3code is open.`
      }
      control={
        <SettingsSelect
          label={gt`Thread notifications`}
          value={mode}
          disabled={requesting}
          options={NOTIFICATION_MODES.map((value) => ({
            value,
            label: m(NOTIFICATION_MODE_LABELS[value]),
          }))}
          onChange={async (value) => {
            setPermissionMessage(null);
            if (hasNotificationSound(value)) unlockNotificationAudio();
            if (hasDesktopNotifications(value)) {
              if (typeof Notification === "undefined" || !window.isSecureContext) {
                setPermissionMessage(
                  gt`Notifications need a supported browser over HTTPS. Sound only is still available.`,
                );
                return;
              }
              setRequesting(true);
              const permission = await settlePromise(() => Notification.requestPermission());
              setRequesting(false);
              if (permission._tag === "Failure") {
                setPermissionMessage(
                  gt`Notifications are unavailable in this browser. Sound only is still available.`,
                );
                return;
              }
              if (permission.value !== "granted") {
                setPermissionMessage(
                  gt`Allow notifications in your browser or system settings, then choose this option again. Sound only is still available.`,
                );
                return;
              }
            }
            updateSettings({ notificationMode: value });
          }}
        />
      }
    />
  );
}
