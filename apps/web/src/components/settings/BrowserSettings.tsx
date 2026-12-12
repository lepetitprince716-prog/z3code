import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";

import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";

const EGO_LITE_URL = "https://github.com/citrolabs/ego-lite";

/** Settings → General: whether this environment's agents get the browser tools. */
export function BrowserSettings() {
  const gt = useGT();
  const { environment } = useSettingsScope();
  if (environment === null) return null;
  return (
    <SettingsSection id="agents" title={gt`Agents`}>
      <BrowserRow key={environment.environmentId} environmentId={environment.environmentId} />
    </SettingsSection>
  );
}

function BrowserRow({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const setting = useSearchableSetting();
  const query = useEnvironmentQuery(
    serverEnvironment.browserAvailability({ environmentId, input: {} }),
    useMessages(),
  );
  const availability = query.data;
  const description =
    query.error !== null ? (
      <span role="alert">{query.error}</span>
    ) : availability === null ? (
      <T>Checking for ego lite…</T>
    ) : !availability.available ? (
      <T>
        ego lite is not installed, so agents get no browser tools.{" "}
        <a
          href={EGO_LITE_URL}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2 hover:text-foreground"
        >
          Get ego lite
        </a>
      </T>
    ) : availability.version === undefined ? (
      <T>Agents can use the browser tools, driving ego lite.</T>
    ) : (
      <T>
        Agents can use the browser tools, driving ego lite <Var>{availability.version}</Var>.
      </T>
    );
  return (
    <SettingsRow
      {...setting("browser")}
      description={description}
      control={
        <Button
          variant="outline"
          size="sm"
          disabled={query.isPending}
          onClick={() => query.refresh()}
        >
          <T>Check again</T>
        </Button>
      }
    />
  );
}
