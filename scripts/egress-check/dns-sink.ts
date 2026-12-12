// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - A standalone probe process with Node built-ins only.
// Answers every DNS query, over UDP and TCP, with "no such name" and records the name asked for.
// It forwards nothing. In the egress check it listens on port 53 of the namespace's loopback,
// where the namespace's /etc/resolv.conf points.
import * as NodeDgram from "node:dgram";
import * as NodeNet from "node:net";

import { appendRecord } from "./records.ts";

export type DnsQuery =
  | { readonly transport: "udp" | "tcp"; readonly name: string; readonly type: number }
  // A message that does not parse is still a query someone sent.
  | { readonly transport: "udp" | "tcp"; readonly raw: string };

const HEADER_LENGTH = 12;

const parseQuestion = (message: Buffer) => {
  let offset = HEADER_LENGTH;
  const labels: Array<string> = [];
  for (let length = message.readUInt8(offset); length !== 0; length = message.readUInt8(offset)) {
    labels.push(message.toString("latin1", offset + 1, offset + 1 + length));
    offset += 1 + length;
  }
  offset += 1;
  return { name: labels.join("."), type: message.readUInt16BE(offset), end: offset + 4 };
};

/** The query's header and question with QR, RA and RCODE 3 (NXDOMAIN) set and no records. */
const nxdomainReply = (query: Buffer, questionEnd: number) => {
  const reply = Buffer.from(query.subarray(0, questionEnd));
  // Keeps the opcode and RD bits of the query.
  reply.writeUInt16BE(0x8000 | (query.readUInt16BE(2) & 0x7900) | 0x0080 | 3, 2);
  reply.writeUInt16BE(1, 4);
  reply.writeUInt16BE(0, 6);
  reply.writeUInt16BE(0, 8);
  reply.writeUInt16BE(0, 10);
  return reply;
};

const answer = (
  message: Buffer,
  transport: "udp" | "tcp",
  onQuery: (query: DnsQuery) => void,
): Buffer | undefined => {
  try {
    const question = parseQuestion(message);
    onQuery({ transport, name: question.name, type: question.type });
    return nxdomainReply(message, question.end);
  } catch {
    onQuery({ transport, raw: message.toString("hex") });
    return undefined;
  }
};

export const startDnsSink = async (options: {
  readonly host: string;
  readonly port: number;
  readonly onQuery: (query: DnsQuery) => void;
}) => {
  const sockets = new Set<NodeNet.Socket>();
  const tcp = NodeNet.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    let pending = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      // Each TCP message carries a two-byte length prefix.
      while (pending.length >= 2 && pending.length >= 2 + pending.readUInt16BE(0)) {
        const message = pending.subarray(2, 2 + pending.readUInt16BE(0));
        pending = pending.subarray(2 + message.length);
        const reply = answer(message, "tcp", options.onQuery);
        if (reply) {
          const length = Buffer.alloc(2);
          length.writeUInt16BE(reply.length);
          socket.write(Buffer.concat([length, reply]));
        }
      }
    });
    socket.on("error", () => socket.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    tcp.once("error", reject);
    tcp.listen(options.port, options.host, resolve);
  });
  const { port } = tcp.address() as NodeNet.AddressInfo;
  const udp = NodeDgram.createSocket(options.host.includes(":") ? "udp6" : "udp4");
  udp.on("message", (message, peer) => {
    const reply = answer(message, "udp", options.onQuery);
    if (reply) udp.send(reply, peer.port, peer.address);
  });
  await new Promise<void>((resolve, reject) => {
    udp.once("error", reject);
    udp.bind(port, options.host, resolve);
  });
  return {
    port,
    close: async () => {
      await new Promise<void>((resolve) => udp.close(() => resolve()));
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => tcp.close(() => resolve()));
    },
  };
};

// node dns-sink.ts <record file> [port]; stops when its standard input closes.
if (import.meta.main) {
  const [file, port = "53"] = process.argv.slice(2);
  if (!file) throw new Error("usage: dns-sink.ts <record file> [port]");
  const sink = await startDnsSink({
    host: "127.0.0.1",
    port: Number(port),
    onQuery: (query) => {
      appendRecord(file, query);
      console.error(`dns-sink: received a ${query.transport.toUpperCase()} query`);
    },
  });
  process.stdin.on("end", () => void sink.close());
  process.stdin.resume();
  console.log(`dns-sink listening on 127.0.0.1:${sink.port}`);
}
