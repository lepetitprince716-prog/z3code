// Counts every packet the namespace sends anywhere but loopback. Kernel log rules are dropped in a
// namespace other than the host's, so destinations go into sets that `nft -j list table` reads.

export const TABLE = "egress_check";

// What the kernel sends by itself when an interface comes up: neighbour discovery and multicast
// listener reports. Counted apart and printed, never judged.
const KERNEL_ICMPV6_TYPES = [
  "nd-router-solicit",
  "nd-neighbor-solicit",
  "nd-neighbor-advert",
  "mld-listener-report",
  "mld2-listener-report",
] as const;

const DESTINATION_SETS = {
  ports4: "ipv4_addr . inet_proto . inet_service",
  ports6: "ipv6_addr . inet_proto . inet_service",
  other4: "ipv4_addr . inet_proto",
  other6: "ipv6_addr . inet_proto",
} as const;

/** Loaded with `nft -f`; the leading two lines make loading it again start from zero. */
export const ruleset = () => `table inet ${TABLE}
delete table inet ${TABLE}
table inet ${TABLE} {
  counter violations { packets 0 bytes 0 }
  counter kernel_icmpv6 { packets 0 bytes 0 }
${Object.entries(DESTINATION_SETS)
  .map(([name, type]) => `  set ${name} { type ${type}; flags dynamic; size 4096; }`)
  .join("\n")}
  chain postrouting {
    type filter hook postrouting priority 0; policy accept;
    oifname "lo" accept
    icmpv6 type { ${KERNEL_ICMPV6_TYPES.join(", ")} } counter name kernel_icmpv6 accept
    counter name violations
    meta nfproto ipv4 meta l4proto { tcp, udp } add @ports4 { ip daddr . meta l4proto . th dport }
    meta nfproto ipv4 meta l4proto != { tcp, udp } add @other4 { ip daddr . meta l4proto }
    meta nfproto ipv6 meta l4proto { tcp, udp } add @ports6 { ip6 daddr . meta l4proto . th dport }
    meta nfproto ipv6 meta l4proto != { tcp, udp } add @other6 { ip6 daddr . meta l4proto }
  }
}
`;

export interface PacketCounts {
  readonly violations: number;
  readonly kernelIcmpv6: number;
  /** "udp 198.51.100.1 port 9" for TCP and UDP, "icmp 198.51.100.1" for the rest. */
  readonly destinations: ReadonlyArray<string>;
}

type Value = string | number;
type Element = { readonly concat: ReadonlyArray<Value> };
type ListedObject = {
  readonly counter?: { readonly name: string; readonly packets: number };
  readonly set?: {
    readonly name: string;
    // Elements print bare, or wrapped when they carry their own attributes.
    readonly elem?: ReadonlyArray<Element | { readonly elem: { readonly val: Element } }>;
  };
};

/** Reads the output of `nft -j list table inet egress_check`. */
export const parsePacketCounts = (listing: string): PacketCounts => {
  const objects = (JSON.parse(listing) as { nftables: ReadonlyArray<ListedObject> }).nftables;
  const counter = (name: string) => {
    const found = objects.find((object) => object.counter?.name === name)?.counter;
    if (!found) throw new Error(`nft listing has no counter ${name}`);
    return found.packets;
  };
  const destinations = objects.flatMap(({ set }) =>
    set && set.name in DESTINATION_SETS
      ? (set.elem ?? []).map((entry) => {
          const [address, protocol, port] = ("elem" in entry ? entry.elem.val : entry).concat;
          return port === undefined
            ? `${protocol} ${address}`
            : `${protocol} ${address} port ${port}`;
        })
      : [],
  );
  return {
    violations: counter("violations"),
    kernelIcmpv6: counter("kernel_icmpv6"),
    destinations,
  };
};
