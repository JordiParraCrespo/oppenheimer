import { PLATFORM_ROLES } from '@oppenheimer/shared';

/** What decides whether an account is a superadmin. */
export interface PlatformAccount {
  id: string;
  /** `user.role`: platform role names, comma-separated. */
  role?: string | null;
}

/**
 * Whether the account is a platform superadmin: by its role, or because the
 * deployment names it a break-glass one (`admin.superadminIds`).
 */
export function isSuperadmin(account: PlatformAccount, breakGlassIds: readonly string[]): boolean {
  const id = account.id.toLowerCase();
  if (breakGlassIds.some((named) => named.toLowerCase() === id)) return true;
  return (account.role ?? '').split(',').some((role) => role.trim() === PLATFORM_ROLES.SUPERADMIN);
}

/**
 * Only a superadmin changes a superadmin's account. An `admin` who could set
 * its password, move its email or read its session tokens could sign in as it,
 * and so hold the `set-role` that is kept from an `admin`.
 */
export function mayChangeAccount(
  actor: PlatformAccount,
  target: PlatformAccount,
  breakGlassIds: readonly string[],
): boolean {
  return !isSuperadmin(target, breakGlassIds) || isSuperadmin(actor, breakGlassIds);
}
