# Relay handshake

The relay wire schemas are in [`packages/contracts/src/relay.ts`](../../packages/contracts/src/relay.ts).
z3code has no relay client or hosted sign-in service.

## The relay is a trusted broker

In the relay protocol, the broker asks an environment to issue a one-time bootstrap credential
bound to the client's DPoP key. The client redeems it with the environment directly. The broker
does not receive the resulting session token, and redeeming the credential requires the client's
proof key.

The environment verifies the broker's signed request against its own identity, the authorized
account, operation, and nonce. The broker verifies the environment's signed response against
the request nonce and client proof key. This authenticates both ends of the exchange; it does
not protect against a broker that controls its signing key and misuses its minting authority.

Direct z3code pairing does not need this broker. See [Environment authentication](./04_environment-auth.md)
for one-time pairing, proof-bound sessions, and WebSocket tickets.
