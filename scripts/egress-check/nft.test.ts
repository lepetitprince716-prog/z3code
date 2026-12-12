import { describe, expect, it } from "vite-plus/test";

import { parsePacketCounts } from "./nft.ts";

// Shaped after libnftables-json; replace with a capture from a real run when the format drifts.
const listing = JSON.stringify({
  nftables: [
    { metainfo: { version: "1.0.9", json_schema_version: 1 } },
    { table: { family: "inet", name: "egress_check", handle: 1 } },
    {
      counter: {
        family: "inet",
        name: "violations",
        table: "egress_check",
        handle: 2,
        packets: 3,
        bytes: 180,
      },
    },
    {
      counter: {
        family: "inet",
        name: "kernel_icmpv6",
        table: "egress_check",
        handle: 3,
        packets: 2,
        bytes: 152,
      },
    },
    {
      set: {
        family: "inet",
        name: "ports4",
        table: "egress_check",
        type: ["ipv4_addr", "inet_proto", "inet_service"],
        handle: 4,
        flags: ["dynamic"],
        elem: [{ concat: ["198.51.100.7", "udp", 9] }],
      },
    },
    {
      set: {
        family: "inet",
        name: "ports6",
        table: "egress_check",
        type: ["ipv6_addr", "inet_proto", "inet_service"],
        handle: 5,
        flags: ["dynamic"],
        elem: [{ elem: { val: { concat: ["2001:db8::7", "tcp", 443] } } }],
      },
    },
    {
      set: {
        family: "inet",
        name: "other4",
        table: "egress_check",
        type: ["ipv4_addr", "inet_proto"],
        handle: 6,
        flags: ["dynamic"],
        elem: [{ concat: ["198.51.100.8", "icmp"] }],
      },
    },
    {
      set: {
        family: "inet",
        name: "other6",
        table: "egress_check",
        type: ["ipv6_addr", "inet_proto"],
        handle: 7,
        flags: ["dynamic"],
      },
    },
  ],
});

describe("parsePacketCounts", () => {
  it("reads both counters and every recorded destination", () => {
    expect(parsePacketCounts(listing)).toEqual({
      violations: 3,
      kernelIcmpv6: 2,
      destinations: ["udp 198.51.100.7 port 9", "tcp 2001:db8::7 port 443", "icmp 198.51.100.8"],
    });
  });

  it("fails when a counter is missing rather than reading it as zero", () => {
    expect(() => parsePacketCounts(JSON.stringify({ nftables: [] }))).toThrow(
      "nft listing has no counter violations",
    );
  });
});
