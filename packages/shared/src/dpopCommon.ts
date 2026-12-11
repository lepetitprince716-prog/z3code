import * as Schema from "effect/Schema";
import * as Base64Url from "effect/encoding/Base64Url";

export const DpopPublicJwk = Schema.Struct({
  kty: Schema.Literal("EC"),
  crv: Schema.Literal("P-256"),
  x: Schema.String.check(Schema.isNonEmpty()),
  y: Schema.String.check(Schema.isNonEmpty()),
});
export type DpopPublicJwk = typeof DpopPublicJwk.Type;

const encodeSegment = (value: unknown) =>
  Base64Url.encode(new TextEncoder().encode(JSON.stringify(value)));

export function dpopSigningInput(
  publicJwk: DpopPublicJwk,
  claims: {
    readonly htm: string;
    readonly htu: string;
    readonly jti: string;
    readonly iat: number;
    readonly ath?: string;
  },
) {
  const { kty, crv, x, y } = publicJwk;
  const header = encodeSegment({ typ: "dpop+jwt", alg: "ES256", jwk: { kty, crv, x, y } });
  return `${header}.${encodeSegment(claims)}`;
}

export function normalizeDpopHtu(url: string): string | null {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    parsed.search = "";
    return parsed.toString();
  } catch {
    return null;
  }
}
