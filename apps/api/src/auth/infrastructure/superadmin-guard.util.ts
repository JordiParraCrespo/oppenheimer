import type { UserId } from '@oppenheimer/shared';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import type { Pool } from 'pg';
import { isUserId } from '../domain/stored-id.policy';
import { mayChangeAccount, type PlatformAccount } from '../domain/superadmin-protection.policy';

/** The refusal's code; `admin-error.util.ts` maps it to `ADMIN_010`. */
export const SUPERADMIN_PROTECTED = 'SUPERADMIN_PROTECTED';

/** An account's id is the server's to choose; the façade never sends one. */
export const ACCOUNT_ID_NOT_SETTABLE = 'ACCOUNT_ID_NOT_SETTABLE';

interface GuardDeps {
  pool: Pick<Pool, 'query'>;
  /** Accounts that are superadmins whatever their `role`. */
  breakGlassIds: readonly string[];
}

interface AdminPlugin {
  endpoints: Record<string, unknown>;
}

/**
 * The admin plugin, refusing an `admin` every call that names a superadmin's
 * account. The plugin asks what the caller may do and never to whom.
 *
 * The check is appended to each endpoint's own middleware rather than written
 * as a `hooks.before`: a hook runs before `bearer()` has turned a token into a
 * session, so it cannot tell who is calling, while here the plugin has already
 * resolved the caller. It holds for the raw routes and for `auth.api.*` alike,
 * and for an endpoint a later version adds, because it goes by the body: every
 * call on one account names it by `userId` or by a session's token.
 *
 * Nor does anybody choose an account's id, which the plugin takes from `data`:
 * `breakGlassIds` can still name an account that was deleted, and whoever made
 * another under that id would hold a superadmin.
 */
export function protectSuperadmins<T extends AdminPlugin>(plugin: T, deps: GuardDeps): T {
  const guard = createAuthMiddleware(async (ctx) => {
    // Before the caller is asked for: `createUser` resolves its own, later.
    if (choosesAccountId(ctx.body)) {
      throw new APIError('BAD_REQUEST', {
        code: ACCOUNT_ID_NOT_SETTABLE,
        message: 'An account’s id cannot be chosen',
      });
    }

    const caller = callerOf(ctx.context);
    const target = targetOf(ctx.body);
    // No session is the endpoint's own to refuse.
    if (!caller || !target) return;

    const [actor, account] = await Promise.all([
      accountById(deps.pool, caller),
      'userId' in target
        ? accountById(deps.pool, target.userId)
        : accountBySessionToken(deps.pool, target.sessionToken),
    ]);
    if (!actor || !account || mayChangeAccount(actor, account, deps.breakGlassIds)) return;

    throw new APIError('FORBIDDEN', {
      code: SUPERADMIN_PROTECTED,
      message: 'Only a superadmin can change a superadmin’s account',
    });
  });

  for (const endpoint of Object.values(plugin.endpoints)) {
    const { options } = endpoint as { options: { use?: unknown[] } };
    options.use = [...(options.use ?? []), guard];
  }
  return plugin;
}

function callerOf(context: unknown): UserId | null {
  const { session } = context as { session?: { user?: { id?: unknown } } | null };
  const id = session?.user?.id;
  return isUserId(id) ? id : null;
}

function choosesAccountId(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) return false;
  const { data } = body as { data?: unknown };
  return typeof data === 'object' && data !== null && 'id' in data;
}

type Target = { userId: UserId } | { sessionToken: string };

function targetOf(body: unknown): Target | null {
  if (typeof body !== 'object' || body === null) return null;
  const { userId, sessionToken } = body as { userId?: unknown; sessionToken?: unknown };
  // The plugin has already coerced both to strings.
  if (isUserId(userId)) return { userId };
  if (typeof sessionToken === 'string') return { sessionToken };
  return null;
}

/** Read from the row, not the session: a role taken away counts at once. */
async function accountById(
  pool: GuardDeps['pool'],
  userId: UserId,
): Promise<PlatformAccount | undefined> {
  const found = await pool.query<PlatformAccount>(
    `SELECT "id", "role" FROM "user" WHERE "id" = $1`,
    [userId],
  );
  return found.rows[0];
}

async function accountBySessionToken(
  pool: GuardDeps['pool'],
  token: string,
): Promise<PlatformAccount | undefined> {
  const found = await pool.query<PlatformAccount>(
    `SELECT u."id", u."role" FROM "session" s JOIN "user" u ON u."id" = s."userId" WHERE s."token" = $1`,
    [token],
  );
  return found.rows[0];
}
