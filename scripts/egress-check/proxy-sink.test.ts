import * as NodeNet from "node:net";
import { describe, expect, it } from "vite-plus/test";

import { type ProxyConnection, startProxySink } from "./proxy-sink.ts";

const withSink = async (run: (port: number) => Promise<void>) => {
  const connections: Array<ProxyConnection> = [];
  const recorded = Promise.withResolvers<void>();
  const sink = await startProxySink({
    host: "127.0.0.1",
    port: 0,
    onConnection: (connection) => {
      connections.push(connection);
      recorded.resolve();
    },
  });
  await run(sink.port);
  await recorded.promise;
  await sink.close();
  return connections;
};

describe("proxy-sink", () => {
  it("records the first lines of a request and refuses it", async () => {
    let response = "";
    const connections = await withSink(async (port) => {
      const socket = NodeNet.connect(port, "127.0.0.1");
      socket.write("CONNECT probe.invalid:443 HTTP/1.1\r\nHost: probe.invalid:443\r\n\r\n");
      socket.on("data", (chunk: Buffer) => (response += chunk.toString()));
      await new Promise((resolve) => socket.once("end", resolve));
    });
    expect(response.startsWith("HTTP/1.1 502 ")).toBe(true);
    expect(connections).toEqual([
      { lines: ["CONNECT probe.invalid:443 HTTP/1.1", "Host: probe.invalid:443"] },
    ]);
  });

  it("records a connection that sends nothing", async () => {
    const connections = await withSink(async (port) => {
      const socket = NodeNet.connect(port, "127.0.0.1");
      await new Promise((resolve) => socket.once("connect", resolve));
      socket.end();
    });
    expect(connections).toEqual([{ lines: [] }]);
  });
});
