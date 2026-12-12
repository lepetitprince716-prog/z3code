// @effect-diagnostics nodeBuiltinImport:off globalConsole:off globalFetch:off - Runs once inside the namespace, with the server's environment.
// Sends on purpose what each probe must catch: one UDP packet each to a documentation IPv4 and
// IPv6 address, a lookup of a reserved name through the system resolver, and a request that
// the proxy variables route to the proxy listener.
import * as NodeDgram from "node:dgram";
import * as NodeDns from "node:dns";

import { SELF_TEST } from "./verdict.ts";

// A failed send is printed, not thrown, so the other probes still get their part.
const send = (type: "udp4" | "udp6", address: string) =>
  new Promise<string>((resolve) => {
    const socket = NodeDgram.createSocket(type);
    socket.send("egress-check", SELF_TEST.port, address, (error) => {
      socket.close();
      resolve(error ? error.message : "sent");
    });
  });

const ipv4 = await send("udp4", SELF_TEST.ipv4);
const ipv6 = await send("udp6", SELF_TEST.ipv6);
const lookup = await NodeDns.promises.lookup(SELF_TEST.name).then(
  ({ address }) => `resolved to ${address}`,
  (error: NodeJS.ErrnoException) => error.code,
);
const proxied = await fetch(`http://${SELF_TEST.ipv4}/`).then(
  (response) => `status ${response.status}`,
  (error: Error) => error.message,
);
console.log(
  `self-test client: IPv4 packet ${ipv4}; IPv6 packet ${ipv6}; lookup ${lookup}; request ${proxied}`,
);
