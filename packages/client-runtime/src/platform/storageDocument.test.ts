import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import {
  BearerConnectionCredential,
  BearerConnectionProfile,
  BearerConnectionRegistration,
} from "../connection/catalog.ts";
import { BearerConnectionTarget } from "../connection/model.ts";
import {
  ConnectionCatalogDocument,
  EMPTY_CONNECTION_CATALOG_DOCUMENT,
  catalogRoutes,
  setRoutesInCatalog,
  registerConnectionInCatalog,
  removeConnectionFromCatalog,
  setConnectionEnabledInCatalog,
  setConnectionPinnedInCatalog,
} from "./storageDocument.ts";

const ENVIRONMENT_ID = EnvironmentId.make("environment-1");
const decodeCatalogDocument = Schema.decodeUnknownSync(ConnectionCatalogDocument);

const BEARER_TARGET = new BearerConnectionTarget({
  environmentId: ENVIRONMENT_ID,
  label: "Remote",
  connectionId: "bearer-1",
});
const BEARER_PROFILE = new BearerConnectionProfile({
  connectionId: BEARER_TARGET.connectionId,
  environmentId: ENVIRONMENT_ID,
  label: BEARER_TARGET.label,
  httpBaseUrl: "https://remote.example.test",
  wsBaseUrl: "wss://remote.example.test",
});
const BEARER_CREDENTIAL = new BearerConnectionCredential({
  token: "bearer-token",
});
describe("ConnectionCatalogDocument", () => {
  it("removes every catalog record owned by an explicit disconnect", () => {
    const registration = new BearerConnectionRegistration({
      target: BEARER_TARGET,
      profile: BEARER_PROFILE,
      credential: BEARER_CREDENTIAL,
    });
    const registered = registerConnectionInCatalog(EMPTY_CONNECTION_CATALOG_DOCUMENT, registration);

    const removed = removeConnectionFromCatalog(registered, ENVIRONMENT_ID);
    expect(removed).toEqual(EMPTY_CONNECTION_CATALOG_DOCUMENT);
    expect(registerConnectionInCatalog(removed, registration)).toEqual(registered);
  });

  it("decodes a document written before the disabled list existed", () => {
    const decoded = decodeCatalogDocument({
      schemaVersion: 1,
      targets: [],
      profiles: [],
      credentials: [],
    });

    expect(decoded.disabledEnvironmentIds).toEqual([]);
    expect(decoded.pinnedEnvironmentIds).toEqual([]);
  });

  it("keeps a direct route when a saved catalog also contains an SSH route", () => {
    const ssh = { connectionId: "ssh-1", environmentId: ENVIRONMENT_ID, label: "Remote" };
    const decoded = decodeCatalogDocument({
      ...EMPTY_CONNECTION_CATALOG_DOCUMENT,
      targets: [{ _tag: "SshConnectionTarget", ...ssh }, BEARER_TARGET],
      profiles: [
        {
          _tag: "SshConnectionProfile",
          ...ssh,
          target: { alias: "remote", hostname: "remote.example.test", username: null, port: 22 },
        },
        BEARER_PROFILE,
      ],
    });
    expect(decoded.targets).toEqual([BEARER_TARGET]);
    expect(decoded.profiles).toEqual([BEARER_PROFILE]);
  });

  it("pins saved and platform environments without touching records, and clears pin on removal", () => {
    const platformId = EnvironmentId.make("platform-1");
    const registered = registerConnectionInCatalog(
      EMPTY_CONNECTION_CATALOG_DOCUMENT,
      new BearerConnectionRegistration({
        target: BEARER_TARGET,
        profile: BEARER_PROFILE,
        credential: BEARER_CREDENTIAL,
      }),
    );

    const pinned = setConnectionPinnedInCatalog(registered, ENVIRONMENT_ID, true);
    expect(pinned.pinnedEnvironmentIds).toEqual([ENVIRONMENT_ID]);
    expect(pinned.targets).toEqual(registered.targets);
    expect(pinned.credentials).toEqual(registered.credentials);
    expect(setConnectionPinnedInCatalog(pinned, ENVIRONMENT_ID, true)).toBe(pinned);

    const withPlatform = setConnectionPinnedInCatalog(pinned, platformId, true);
    expect(withPlatform.pinnedEnvironmentIds).toEqual([ENVIRONMENT_ID, platformId]);

    expect(
      setConnectionPinnedInCatalog(withPlatform, platformId, false).pinnedEnvironmentIds,
    ).toEqual([ENVIRONMENT_ID]);
    expect(
      registerConnectionInCatalog(
        pinned,
        new BearerConnectionRegistration({
          target: BEARER_TARGET,
          profile: BEARER_PROFILE,
          credential: BEARER_CREDENTIAL,
        }),
      ).pinnedEnvironmentIds,
    ).toEqual([ENVIRONMENT_ID]);
    expect(removeConnectionFromCatalog(withPlatform, ENVIRONMENT_ID).pinnedEnvironmentIds).toEqual([
      platformId,
    ]);
  });

  it("switches a saved environment off and back on without touching its records", () => {
    const registered = registerConnectionInCatalog(
      EMPTY_CONNECTION_CATALOG_DOCUMENT,
      new BearerConnectionRegistration({
        target: BEARER_TARGET,
        profile: BEARER_PROFILE,
        credential: BEARER_CREDENTIAL,
      }),
    );

    const disabled = setConnectionEnabledInCatalog(registered, ENVIRONMENT_ID, false);
    expect(disabled.disabledEnvironmentIds).toEqual([ENVIRONMENT_ID]);
    expect(disabled.targets).toEqual(registered.targets);
    expect(disabled.credentials).toEqual(registered.credentials);
    expect(
      setConnectionEnabledInCatalog(disabled, ENVIRONMENT_ID, false).disabledEnvironmentIds,
    ).toEqual([ENVIRONMENT_ID]);

    expect(
      setConnectionEnabledInCatalog(disabled, ENVIRONMENT_ID, true).disabledEnvironmentIds,
    ).toEqual([]);
    expect(
      registerConnectionInCatalog(
        disabled,
        new BearerConnectionRegistration({
          target: BEARER_TARGET,
          profile: BEARER_PROFILE,
          credential: BEARER_CREDENTIAL,
        }),
      ).disabledEnvironmentIds,
    ).toEqual([ENVIRONMENT_ID]);
    expect(removeConnectionFromCatalog(disabled, ENVIRONMENT_ID).disabledEnvironmentIds).toEqual(
      [],
    );
  });

  it("keeps every route of an environment and drops only a removed route's records", () => {
    const withBearer = registerConnectionInCatalog(
      EMPTY_CONNECTION_CATALOG_DOCUMENT,
      new BearerConnectionRegistration({
        target: BEARER_TARGET,
        profile: BEARER_PROFILE,
        credential: BEARER_CREDENTIAL,
      }),
    );
    const alternate = new BearerConnectionTarget({ ...BEARER_TARGET, connectionId: "bearer-2" });
    const profile = new BearerConnectionProfile({
      ...BEARER_PROFILE,
      connectionId: alternate.connectionId,
      httpBaseUrl: "https://alternate.example.test/",
      wsBaseUrl: "wss://alternate.example.test/",
    });
    const withBoth = registerConnectionInCatalog(
      withBearer,
      new BearerConnectionRegistration({
        target: alternate,
        profile,
        credential: BEARER_CREDENTIAL,
      }),
      [BEARER_TARGET, alternate],
    );
    expect(catalogRoutes(withBoth, ENVIRONMENT_ID)).toEqual([BEARER_TARGET, alternate]);
    expect(withBoth.credentials).toHaveLength(2);

    const alternateOnly = setRoutesInCatalog(withBoth, ENVIRONMENT_ID, [alternate]);
    expect(alternateOnly.targets).toEqual([alternate]);
    expect(alternateOnly.profiles).toEqual([profile]);
    expect(alternateOnly.credentials).toHaveLength(1);

    const bearerOnly = setRoutesInCatalog(withBoth, ENVIRONMENT_ID, [BEARER_TARGET]);
    expect(bearerOnly.profiles).toEqual([BEARER_PROFILE]);
    expect(bearerOnly.credentials).toHaveLength(1);
  });
});
