import type { HostNetwork } from '../inventory/host-metadata.types';

/** An IPv4 address written as IPv6, `::ffff:203.0.113.7`: the same machine under another name. */
export const IPV4_MAPPED_ADDRESS = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

/**
 * Whether a host's network move is worth an email to its owner: only a change
 * of **country** or
 * **network operator** (ASN). Cafés on one ISP or a provider renumbering go on the
 * timeline and mail nobody; another country or operator is what a stolen key looks
 * like. Both sides must be known to differ, so without an IP database no email is
 * ever sent on a guess.
 */
export function networkMoveIsNotable(from: HostNetwork, to: HostNetwork): boolean {
  const countryMoved =
    from.countryCode !== null && to.countryCode !== null && from.countryCode !== to.countryCode;
  const operatorMoved = from.asn !== null && to.asn !== null && from.asn !== to.asn;
  return countryMoved || operatorMoved;
}
