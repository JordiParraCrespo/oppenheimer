/**
 * One display name as the `firstName` and `lastName` every account row must
 * have, for the ways in that ask for one name: an OAuth provider's profile and
 * an administrator creating an account.
 */
export function splitName(name?: string | null): { firstName: string; lastName: string } {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'User', lastName: '' };
  const [firstName, ...rest] = parts;
  return { firstName, lastName: rest.join(' ') };
}
