import { foreignKeyViolationOf } from '@oppenheimer/backend-ddd';
import type { GenericEndpointContext } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { Pool } from 'pg';

/** The refusal's code; `organization-error.util.ts` maps it to `ORG_017`. */
export const ORGANIZATION_HOLDS_SESSIONS = 'ORGANIZATION_HOLDS_SESSIONS';

/** What refuses the delete: a session keeps its organization, and its project. */
const SESSION_FOREIGN_KEYS: readonly (string | null)[] = [
  'FK_work_session_organization',
  'FK_work_session_project',
];

/**
 * Deletes the organization in one statement, before the plugin does.
 *
 * The plugin deletes the members, then the invitations, then the organization,
 * each in its own transaction. `work_session` refuses to lose its organization,
 * so for one that holds sessions only the last delete failed, and its owner was
 * already out of it. Here the foreign keys take the members and the invitations
 * with the row, or nothing goes; the plugin then finds nothing left to delete.
 *
 * The plugin has also cleared the caller's active organization by now, so a
 * refusal puts it back.
 */
export async function deleteOrganizationWhole(
  pool: Pick<Pool, 'query'>,
  organizationId: string,
  ctx: GenericEndpointContext | undefined,
): Promise<void> {
  try {
    // allow(foreign-table-write): the provider's own delete of its own row, made to happen in one statement
    await pool.query(`DELETE FROM "organization" WHERE "id" = $1`, [organizationId]);
  } catch (error) {
    await restoreActiveOrganization(organizationId, ctx);
    if (!SESSION_FOREIGN_KEYS.includes(foreignKeyViolationOf(error))) throw error;
    // allow(lost-cause): the code says which key refused, and an APIError's cause would sit in its answer's body
    throw new APIError('CONFLICT', {
      code: ORGANIZATION_HOLDS_SESSIONS,
      message: 'An organization that holds sessions cannot be deleted',
    });
  }
}

async function restoreActiveOrganization(
  organizationId: string,
  ctx: GenericEndpointContext | undefined,
): Promise<void> {
  // As it was when the call came in.
  const session = ctx?.context.session?.session;
  if (!ctx || session?.activeOrganizationId !== organizationId) return;
  await ctx.context.internalAdapter.updateSession(session.token, {
    activeOrganizationId: organizationId,
  });
}
