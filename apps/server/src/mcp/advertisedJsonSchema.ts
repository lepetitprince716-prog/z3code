import * as Predicate from "effect/Predicate";
import * as SchemaAST from "effect/SchemaAST";
import { Tool } from "effect/ai";

declare module "effect/Schema" {
  namespace Annotations {
    interface Annotations {
      /** On an optional tool parameter: `null` means something other than omitting it, so advertise it. */
      readonly advertiseNull?: boolean | undefined;
    }
  }
}

type Json = unknown;
type JsonObject = { [key: string]: Json };

const isNullSchema = (value: Json) =>
  Predicate.isObject(value) && value.type === "null" && Object.keys(value).length === 1;

const isBareAnyOf = (value: Json): value is { anyOf: Array<Json> } =>
  Predicate.isObject(value) && Array.isArray(value.anyOf) && Object.keys(value).length === 1;

// A `Schema.fromJsonString` fallback. Advertised beside object shapes, it invites stringified input.
const isJsonStringSchema = (value: Json) =>
  Predicate.isObject(value) &&
  value.type === "string" &&
  value.contentMediaType === "application/json";

const SAFE_INTEGER_BOUNDS: Record<string, number> = {
  maximum: Number.MAX_SAFE_INTEGER,
  minimum: Number.MIN_SAFE_INTEGER,
};

// Gemini rejects function declarations whose enums hold anything but strings.
const isNonStringEnum = (key: string, value: Json) =>
  key === "enum" && Array.isArray(value) && value.some((item) => typeof item !== "string");

const tagOf = (branch: JsonObject, key: string): Json => {
  const property = Predicate.isObject(branch.properties) ? branch.properties[key] : undefined;
  return Predicate.isObject(property) && Array.isArray(property.enum) && property.enum.length === 1
    ? property.enum[0]
    : undefined;
};

/** One object for a tagged union of objects: each property once, the tag listing every value. */
const mergeTaggedObjects = (branches: ReadonlyArray<Json>): JsonObject | undefined => {
  if (branches.length < 2) return undefined;
  const objects = branches.filter(
    (branch): branch is JsonObject & { properties: JsonObject } =>
      Predicate.isObject(branch) &&
      branch.type === "object" &&
      Predicate.isObject(branch.properties),
  );
  if (objects.length !== branches.length) return undefined;
  const tag = Object.keys(objects[0]!.properties).find((key) => {
    const values = objects.map((object) => tagOf(object, key));
    return values.every((value) => value !== undefined) && new Set(values).size === values.length;
  });
  if (tag === undefined) return undefined;
  const properties: JsonObject = {
    [tag]: { type: "string", enum: objects.map((object) => tagOf(object, tag)) },
  };
  for (const object of objects) {
    for (const [name, property] of Object.entries(object.properties)) {
      if (name === tag) continue;
      const seen = properties[name];
      if (seen === undefined) properties[name] = property;
      else if (JSON.stringify(seen) !== JSON.stringify(property)) {
        const options = Predicate.isObject(seen) && isBareAnyOf(seen) ? seen.anyOf : [seen];
        if (!options.some((option) => JSON.stringify(option) === JSON.stringify(property)))
          properties[name] = { anyOf: [...options, property] };
      }
    }
  }
  const [first = [], ...others] = objects.map((object) =>
    Array.isArray(object.required) ? object.required : [],
  );
  const requiredByAll = first.filter(
    (name) => name !== tag && others.every((required) => required.includes(name)),
  );
  return { type: "object", properties, required: [tag, ...requiredByAll] };
};

const isObjectMap = (branch: Json): branch is JsonObject =>
  Predicate.isObject(branch) &&
  branch.type === "object" &&
  (branch.properties === undefined ||
    (Predicate.isObject(branch.properties) && Object.keys(branch.properties).length === 0));

const isArrayOfObjects = (branch: Json) =>
  Predicate.isObject(branch) &&
  branch.type === "array" &&
  Predicate.isObject(branch.items) &&
  branch.items.type === "object";

/** Cursor's CallDynamicTool strips or corrupts a nested array-or-object union. Advertise the object map. */
const preferObjectMapOverItemArray = (branches: ReadonlyArray<Json>): JsonObject | undefined => {
  if (branches.length !== 2) return undefined;
  const objectMap = branches.find(isObjectMap);
  const itemArray = branches.find(isArrayOfObjects);
  return objectMap && itemArray ? objectMap : undefined;
};

const compact = (
  schema: Json,
  optional: boolean,
  keepsNull: ReadonlySet<string> = new Set(),
): Json => {
  if (Array.isArray(schema)) return schema.map((item) => compact(item, false));
  if (!Predicate.isObject(schema)) return schema;
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  let result: JsonObject = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === "additionalProperties" && value === true) continue;
    if (SAFE_INTEGER_BOUNDS[key] === value) continue;
    if (isNonStringEnum(key, value)) continue;
    result[key] =
      key === "properties" && Predicate.isObject(value)
        ? Object.fromEntries(
            Object.entries(value).map(([name, property]) => [
              name,
              compact(property, !required.has(name) && !keepsNull.has(name)),
            ]),
          )
        : compact(value, false);
  }
  if (Array.isArray(result.anyOf)) {
    const branches = result.anyOf
      .flatMap((branch) => (isBareAnyOf(branch) ? branch.anyOf : [branch]))
      .filter((branch) => !(optional && isNullSchema(branch)) && !isJsonStringSchema(branch))
      .filter(
        (branch, index, all) =>
          all.findIndex((other) => JSON.stringify(other) === JSON.stringify(branch)) === index,
      );
    const { anyOf: _anyOf, ...rest } = result;
    const only =
      branches.length === 1
        ? branches[0]
        : (mergeTaggedObjects(branches) ?? preferObjectMapOverItemArray(branches));
    result = Predicate.isObject(only) ? { ...only, ...rest } : { ...rest, anyOf: branches };
  }
  return result;
};

// Give agents a short shape for nested records. Decoding uses the complete codec, including
// fields only a workstation sends over a link.
function describeRecords(tool: string, properties: JsonObject) {
  const record = (description: string) => ({ type: "object", description });
  const items = (name: string, shape: string) => {
    const property = properties[name];
    if (Predicate.isObject(property)) properties[name] = { ...property, items: record(shape) };
  };
  switch (tool) {
    case "thread_launch":
      delete properties.delegatedFrom;
      delete properties.workstationCard;
      properties.workspaceStrategy = record(
        "{type:worktree,baseRef,branch?,repositories?:{path}[]} or {type:existing_worktree,worktreePath}. Default: root.",
      );
      items("attachments", "{type:image|file,id,name,mimeType,sizeBytes,source?}");
      break;
    case "thread_wait":
      delete properties.handoff;
      break;
    case "attachment_prepare_upload":
      properties.upload = record("{type:image|file,name,mimeType,sizeBytes}");
      break;
    case "thread_send_attachments":
      items("attachments", "{type:image|file,id,name,mimeType,sizeBytes,source?}");
      break;
    case "schedule_task":
      properties.schedule = record(
        "{type:interval,everyMs>=60000}, {type:fixed_time,timeOfDay,weekdays?:0-6[]}, {type:once,runAt} or {type:webhook,signature?:{header,encoding,prefix,secretEnv?},dedupe?:{replayKey?,coalesceKey?,coalesceWindowSeconds?},filters?:{path,op,value?}[]}",
      );
      break;
    case "project_update":
    case "project_create":
      if (properties.projectIcon) {
        properties.projectIcon = record(
          "{kind:lucide,name,color?}, {kind:emoji,emoji} or {kind:monogram,text,color?}",
        );
      }
      items(
        "scripts",
        "{id,name,command,icon,runOnWorktreeCreate,runOnSettle?,stopOnSettle?,async?}",
      );
      items("trackedFolders", "{path,name}, absolute paths");
      break;
    case "create_threads":
      items(
        "threads",
        "{title?,prompt?,target?:{providerInstanceId?,driverKind?,model?,options?},runtimeMode?,interactionMode?}",
      );
      break;
    case "handoff_update":
      items("pointers", "{environmentId,path}");
      items("refs", "{repository,ref}");
      break;
  }
}

/**
 * The input schema z3code advertises for a tool, without JSON noise every thread pays for. Optional
 * properties lose their `null` branch unless annotated `advertiseNull`. Tagged unions become one
 * object, array-or-object maps the object map. Decoding still uses the full schema.
 */
export const advertisedJsonSchema = (tool: Tool.Any) => {
  const parameters = tool.parametersSchema.ast;
  const keepsNull = new Set(
    SchemaAST.isObjects(parameters)
      ? parameters.propertySignatures
          .filter((property) => property.type.context?.annotations?.advertiseNull === true)
          .map((property) => String(property.name))
      : [],
  );
  const schema = compact(Tool.getJsonSchema(tool), false, keepsNull);
  if (Predicate.isObject(schema) && Predicate.isObject(schema.properties)) {
    describeRecords(tool.name, schema.properties);
  }
  return schema as ReturnType<typeof Tool.getJsonSchema>;
};
