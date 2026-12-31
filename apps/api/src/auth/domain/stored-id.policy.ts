import type { OrganizationId } from '@oppenheimer/shared';

/**
 * Whether a value we stored ourselves (a session, a job's payload, a delivery)
 * holds a workspace's id. It was typed when it was written, so any text is one,
 * and a value that is not a uuid goes on to where it is read. What a client
 * sends is parsed with `organizationIdSchema` instead.
 */
export function isOrganizationId(value: unknown): value is OrganizationId {
  return typeof value === 'string';
}
