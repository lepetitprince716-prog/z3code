import { builtInSourceControlDefinitions } from "@t3tools/source-control-definitions/registry";

export {
  type SourceControlDefinition,
  type SourceControlIcon,
} from "@t3tools/source-control-core/shared/definition";

export const sourceControlClients = builtInSourceControlDefinitions;
