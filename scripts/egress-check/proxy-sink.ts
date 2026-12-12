// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - A standalone probe process with Node built-ins only.
// The address every proxy variable points at during the egress check. It records the first lines
// of each connection, answers 502 and closes, so nothing reaches past it.
import * as NodeNet from "node:net";

import { appendRecord } from "./records.ts";

export interface ProxyConnection {
  readonly lines: ReadonlyArray<string>;
}

const MAX_BYTES = 2048;
const MAX_LINES = 5;

export const firstLines = (data: Buffer) =>
  data
    .toString("latin1")
    .split("\r\n")
    .filter((line) => line.length > 0)
    .slice(0, MAX_LINES);

export const startProxySink = async (options: {
  readonly host: string;
  readonly port: number;
  readonly onConnection: (connection: ProxyConnection) => void;
}) => {
  const sockets = new Set<NodeNet.Socket>();
  const server = NodeNet.createServer((socket) => {
    sockets.add(socket);
    let received = Buffer.alloc(0);
    let recorded = false;
    // A client that connects and sends nothing still counts, once it goes away.
    const record = () => {
      if (recorded) return;
      recorded = true;
      options.onConnection({ lines: firstLines(received) });
    };
    socket.on("data", (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]).subarray(0, MAX_BYTES);
      if (received.includes("\r\n\r\n") || received.length >= MAX_BYTES) {
        record();
        socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      }
    });
    socket.on("close", () => {
      record();
      sockets.delete(socket);
    });
    socket.on("error", () => socket.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, resolve);
  });
  return {
    port: (server.address() as NodeNet.AddressInfo).port,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
};

// node proxy-sink.ts <record file> <port>; stops when its standard input closes.
if (import.meta.main) {
  const [file, port] = process.argv.slice(2);
  if (!file || !port) throw new Error("usage: proxy-sink.ts <record file> <port>");
  const sink = await startProxySink({
    host: "127.0.0.1",
    port: Number(port),
    onConnection: (connection) => appendRecord(file, connection),
  });
  // Closing records the connections still open, so read the records after it exits.
  process.stdin.on("end", () => void sink.close());
  process.stdin.resume();
  console.log(`proxy-sink listening on 127.0.0.1:${sink.port}`);
}
