import { registerAs } from '@nestjs/config';

/**
 * Break-glass superadmins, named by user id whatever their `role`, so that the
 * first one can be made before any role is assigned. Read here for the admin
 * module's config and by the Better Auth instance, which is built before Nest.
 */
export function superadminIdsFromEnv(): string[] {
  return (process.env.BETTER_AUTH_ADMIN_USER_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

export const adminConfig = registerAs('admin', () => ({
  /**
   * Session rows read at a time when an account's sessions are listed whole;
   * every page is read. Set in code: it tunes a query, and a deployment has no
   * reason to choose it.
   */
  sessionPageSize: 500,
  superadminIds: superadminIdsFromEnv(),
}));
