const IPV4_MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

/**
 * An address with IPv4-mapped IPv6 (`::ffff:203.0.113.7`, what a dual-stack
 * server reports for an IPv4 client) unwrapped, so one machine is one address;
 * any other address as it is.
 */
export function unmappedIpAddress(address: string): string {
  return IPV4_MAPPED.exec(address)?.[1] ?? address;
}
