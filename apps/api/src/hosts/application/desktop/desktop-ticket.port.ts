import { type CacheKey, cacheKey } from '@oppenheimer/backend-cache';
import type { HostId, OrganizationId, UserId } from '@oppenheimer/shared';

/** Where a desktop ticket is kept in the cache, until it is redeemed. */
export function desktopTicketKey(ticket: string): CacheKey<DesktopTicket> {
  return cacheKey('desktop', ticket);
}

/** The path the console opens a desktop's socket on, on this API's own origin. */
export const DESKTOP_SOCKET_PATH = '/api/v1/relay/desktop';

/**
 * What a desktop ticket authorises, as `IssueDesktopTicketCommandHandler`
 * stores it and the relay reads it back on redemption: one person watching
 * one host's desktop, judged in one workspace. Published here, beside the
 * port that re-checks it (`HostAccessPort.assertUsable`), because the two
 * are one contract.
 */
export interface DesktopTicket {
  hostId: HostId;
  organizationId: OrganizationId;
  userId: UserId;
}
