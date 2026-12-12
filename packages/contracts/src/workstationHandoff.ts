import * as Schema from "effect/Schema";
import {
  EnvironmentId,
  IsoDateTime,
  PositiveInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ProviderOptionSelections } from "./model.ts";
import { ProviderDriverKind, ProviderInstanceId } from "./providerInstance.ts";
import { ProviderInteractionMode, RuntimeMode } from "./providerPolicy.ts";

const encoder = new TextEncoder();
export const HandoffBrief = Schema.Struct({
  goal: TrimmedNonEmptyString,
  currentState: Schema.optionalKey(Schema.String),
  decisions: Schema.optionalKey(Schema.String),
  blockers: Schema.optionalKey(Schema.String),
  nextSteps: Schema.optionalKey(Schema.String),
}).check(
  Schema.makeFilter((brief) => encoder.encode(Object.values(brief).join("")).byteLength <= 2048, {
    message: "The brief must fit in 2048 UTF-8 bytes across all fields.",
  }),
);
export type HandoffBrief = typeof HandoffBrief.Type;
export const isHandoffBrief = Schema.is(HandoffBrief);

const HandoffAuthor = Schema.Struct({
  environmentId: EnvironmentId,
  threadId: ThreadId,
  providerInstanceId: ProviderInstanceId,
  model: TrimmedNonEmptyString,
});
export type HandoffAuthor = typeof HandoffAuthor.Type;

const HandoffReferences = {
  pointers: Schema.optionalKey(
    Schema.Array(Schema.Struct({ environmentId: EnvironmentId, path: TrimmedNonEmptyString })),
  ),
  refs: Schema.optionalKey(
    Schema.Array(Schema.Struct({ repository: TrimmedNonEmptyString, ref: TrimmedNonEmptyString })),
  ),
};

export const HandoffContent = Schema.Struct({
  kind: Schema.Literals(["dispatch", "handoff"]),
  to: Schema.Struct({
    environmentId: EnvironmentId,
    projectId: Schema.optionalKey(ProjectId),
    driverKind: Schema.optionalKey(ProviderDriverKind),
    providerInstanceId: Schema.optionalKey(ProviderInstanceId),
    model: Schema.optionalKey(TrimmedNonEmptyString),
    options: Schema.optionalKey(ProviderOptionSelections),
  }),
  runtimeMode: Schema.optionalKey(RuntimeMode),
  interactionMode: Schema.optionalKey(ProviderInteractionMode),
  task: Schema.optionalKey(Schema.Struct({ id: TrimmedNonEmptyString, home: EnvironmentId })),
  brief: HandoffBrief,
  ...HandoffReferences,
});
export type HandoffContent = typeof HandoffContent.Type;

export const HandoffDecision = Schema.Struct({
  threadId: ThreadId,
  cardId: TrimmedNonEmptyString,
  action: Schema.Literals(["save", "send", "discard"]),
  content: Schema.optionalKey(HandoffContent),
});
export type HandoffDecision = typeof HandoffDecision.Type;

export const HandoffCard = Schema.Struct({
  id: TrimmedNonEmptyString,
  createdAt: IsoDateTime,
  from: HandoffAuthor,
  ...HandoffContent.fields,
});
export type HandoffCard = typeof HandoffCard.Type;

export const HandoffUpdateInput = Schema.Struct({
  revision: PositiveInt,
  status: Schema.Literals(["running", "blocked", "returned", "declined", "cancelled"]),
  note: Schema.String.check(
    Schema.makeFilter((text) => encoder.encode(text).byteLength <= 1024, {
      message: "The update must fit in 1024 UTF-8 bytes.",
    }),
  ),
  ...HandoffReferences,
});
export type HandoffUpdateInput = typeof HandoffUpdateInput.Type;

export const HandoffUpdate = Schema.Struct({
  ...HandoffUpdateInput.fields,
  author: HandoffAuthor,
  createdAt: IsoDateTime,
});
export type HandoffUpdate = typeof HandoffUpdate.Type;

export const WorkstationHandoff = Schema.Struct({
  card: HandoffCard,
  direction: Schema.Literals(["draft", "discarded", "outgoing", "incoming"]),
  targetThreadId: Schema.optionalKey(ThreadId),
  updates: Schema.Array(HandoffUpdate),
});
export type WorkstationHandoff = typeof WorkstationHandoff.Type;

export const HandoffChange = Schema.Union([
  Schema.Struct({
    action: Schema.Literals(["draft", "send", "receive"]),
    card: HandoffCard,
  }),
  Schema.Struct({ action: Schema.Literal("discard"), cardId: TrimmedNonEmptyString }),
  Schema.Struct({
    action: Schema.Literal("started"),
    cardId: TrimmedNonEmptyString,
    threadId: ThreadId,
  }),
  Schema.Struct({
    action: Schema.Literal("update"),
    cardId: TrimmedNonEmptyString,
    update: HandoffUpdate,
  }),
]);
export type HandoffChange = typeof HandoffChange.Type;

export function handoffIsDone(handoff: WorkstationHandoff): boolean {
  const status = handoff.updates.at(-1)?.status;
  return status === "returned" || status === "declined" || status === "cancelled";
}
