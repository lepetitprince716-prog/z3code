// @effect-diagnostics-next-line nodeBuiltinImport:off -- Links keep a PKCS#8 key in the server's existing secret store.
import * as NodeCrypto from "node:crypto";
import { computeDpopAccessTokenHash } from "@t3tools/shared/dpop";
import { dpopSigningInput, DpopPublicJwk } from "@t3tools/shared/dpopCommon";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ token: Schema.String, key: Schema.String })),
);

const decodePublicKey = Schema.decodeUnknownSync(DpopPublicJwk);

function signer(key: NodeCrypto.KeyObject) {
  const jwk = decodePublicKey(NodeCrypto.createPublicKey(key).export({ format: "jwk" }));
  return (url: string, token?: string) =>
    Clock.currentTimeMillis.pipe(
      Effect.map((now) => {
        const input = dpopSigningInput(jwk, {
          htm: "POST",
          htu: url,
          jti: NodeCrypto.randomUUID(),
          iat: Math.floor(now / 1000),
          ...(token ? { ath: computeDpopAccessTokenHash(token) } : {}),
        });
        const signature = NodeCrypto.sign("sha256", Buffer.from(input), {
          key,
          dsaEncoding: "ieee-p1363",
        });
        return `${input}.${signature.toString("base64url")}`;
      }),
    );
}

export const create = Effect.sync(() => {
  const { privateKey } = NodeCrypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  return {
    proof: signer(privateKey),
    encode: (token: string) => {
      const key = privateKey.export({ type: "pkcs8", format: "pem" });
      return new TextEncoder().encode(JSON.stringify({ token, key }));
    },
  };
});

export function read(bytes: Uint8Array) {
  try {
    const { token, key } = decode(new TextDecoder().decode(bytes));
    const sign = signer(NodeCrypto.createPrivateKey(key));
    return { token, proof: (url: string) => sign(url, token) };
  } catch {
    // A link saved before proof binding contains only a bearer token. It needs a new pairing.
    return undefined;
  }
}
