import type { DeviceAccount } from '@oppenheimer/shared';
import type { OrganizationEntity } from './organization.entity';

/**
 * The workspace a tab works in: its account's own, the one whose slug the
 * device's account list names. The list of organizations is already the tab's
 * account's (every request names it), so with one there it is that one; with
 * none, or a slug that matches nothing when several are listed, there is no
 * workspace to follow rather than a guess.
 */
export function tabWorkspace(
  organizations: readonly OrganizationEntity[] | undefined,
  account: DeviceAccount | undefined,
): OrganizationEntity | undefined {
  if (!organizations || organizations.length === 0) return undefined;
  const slug = account?.workspace?.slug;
  const named = slug ? organizations.find((organization) => organization.slug === slug) : undefined;
  if (named) return named;
  return organizations.length === 1 ? organizations[0] : undefined;
}
