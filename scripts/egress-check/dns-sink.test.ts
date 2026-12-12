import * as NodeDgram from "node:dgram";
import * as NodeDns from "node:dns";
import * as NodeNet from "node:net";
import { describe, expect, it } from "vite-plus/test";

import { type DnsQuery, startDnsSink } from "./dns-sink.ts";

const encodeQuery = (name: string, id: number) => {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id, 0);
  header.writeUInt16BE(0x0100, 2);
  header.writeUInt16BE(1, 4);
  const labels = name
    .split(".")
    .map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)]));
  return Buffer.concat([header, ...labels, Buffer.from([0, 0, 1, 0, 1])]);
};

const withSink = async (run: (port: number, queries: Array<DnsQuery>) => Promise<void>) => {
  const queries: Array<DnsQuery> = [];
  const sink = await startDnsSink({
    host: "127.0.0.1",
    port: 0,
    onQuery: (query) => queries.push(query),
  });
  try {
    await run(sink.port, queries);
  } finally {
    await sink.close();
  }
};

describe("dns-sink", () => {
  it("answers a resolver with no such name and records the name", async () => {
    await withSink(async (port, queries) => {
      const resolver = new NodeDns.promises.Resolver({ tries: 1 });
      resolver.setServers([`127.0.0.1:${port}`]);
      await expect(resolver.resolve4("probe.invalid")).rejects.toMatchObject({
        code: "ENOTFOUND",
      });
      expect(queries).toEqual([{ transport: "udp", name: "probe.invalid", type: 1 }]);
    });
  });

  it("answers over TCP behind the length prefix", async () => {
    await withSink(async (port, queries) => {
      const query = encodeQuery("tcp-probe.invalid", 0xbeef);
      const prefix = Buffer.alloc(2);
      prefix.writeUInt16BE(query.length);
      const socket = NodeNet.connect(port, "127.0.0.1");
      socket.write(Buffer.concat([prefix, query]));
      const reply = await new Promise<Buffer>((resolve) => socket.once("data", resolve));
      socket.destroy();
      expect(reply.readUInt16BE(0)).toBe(reply.length - 2);
      expect(reply.readUInt16BE(2)).toBe(0xbeef);
      expect(reply.readUInt16BE(4) & 0x800f).toBe(0x8003);
      expect(queries).toEqual([{ transport: "tcp", name: "tcp-probe.invalid", type: 1 }]);
    });
  });

  it("records a message it cannot parse", async () => {
    const queries: Array<DnsQuery> = [];
    const recorded = Promise.withResolvers<void>();
    const sink = await startDnsSink({
      host: "127.0.0.1",
      port: 0,
      onQuery: (query) => {
        queries.push(query);
        recorded.resolve();
      },
    });
    const client = NodeDgram.createSocket("udp4");
    client.send(Buffer.from([1, 2, 3]), sink.port, "127.0.0.1");
    await recorded.promise;
    client.close();
    await sink.close();
    expect(queries).toEqual([{ transport: "udp", raw: "010203" }]);
  });
});
