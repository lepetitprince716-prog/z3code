import type { VcsError } from "@t3tools/contracts";
import type { ProjectionRepositoryError } from "../persistence/Errors.ts";

export type CheckpointStoreError = VcsError;
export type CheckpointServiceError = CheckpointStoreError | ProjectionRepositoryError;
