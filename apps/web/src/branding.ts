import { formatAppDisplayName, resolveWebAppStageLabel } from "./branding.logic";

export const APP_BASE_NAME = "T3 Code";
export const APP_STAGE_LABEL = resolveWebAppStageLabel({
  development: import.meta.env.DEV,
});
export const APP_DISPLAY_NAME = formatAppDisplayName({
  baseName: APP_BASE_NAME,
  stageLabel: APP_STAGE_LABEL,
});
export const APP_VERSION = import.meta.env.APP_VERSION || "0.0.0";
