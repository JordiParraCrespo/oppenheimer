import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { GenericEndpointContext } from 'better-auth';
import { APIError } from 'better-auth/api';
import {
  EraseOrganizationCommand,
  type EraseOrganizationOutcome,
} from '../commands/erase-organization/erase-organization.command';
import { dispatchFromAuthHookOrFail } from './auth-command-bus.util';

/** The refusal's code; `organization-error.util.ts` maps it to `ORG_017`. */
export const ORGANIZATION_HOLDS_SESSIONS = 'ORGANIZATION_HOLDS_SESSIONS';

interface OrganizationDelete {
  organizationId: OrganizationId;
  /** Who deletes it: what a failure is logged with. */
  userId: UserId;
}

/**
 * Deletes the organization in one statement, before the plugin does.
 *
 * The plugin deletes the members, then the invitations, then the organization,
 * each in its own transaction. `work_session` refuses to lose its organization,
 * so for one that holds sessions only the last delete failed, and its owner was
 * already out of it. Here the foreign keys take the members and the invitations
 * with the row, or nothing goes; the plugin then finds nothing left to delete.
 * The use case stages what other modules owe the delete in the same
 * transaction, which the plugin's own could not. The plugin holds none open
 * while it awaits this hook, so the two never wait for each other.
 *
 * The plugin has also cleared the caller's active organization by now, so a
 * refusal or a failure puts it back.
 */
export async function deleteOrganizationWhole(
  { organizationId, userId }: OrganizationDelete,
  ctx: GenericEndpointContext | undefined,
): Promise<void> {
  let outcome: EraseOrganizationOutcome;
  try {
    outcome = await dispatchFromAuthHookOrFail<EraseOrganizationOutcome>(
      new EraseOrganizationCommand({ organizationId }),
      { description: 'delete an organization', userId },
    );
  } catch (error) {
    await restoreActiveOrganization(organizationId, ctx);
    throw error;
  }
  if (outcome === 'erased') return;

  await restoreActiveOrganization(organizationId, ctx);
  throw new APIError('CONFLICT', {
    code: ORGANIZATION_HOLDS_SESSIONS,
    message: 'An organization that holds sessions cannot be deleted',
  });
}

async function restoreActiveOrganization(
  organizationId: OrganizationId,
  ctx: GenericEndpointContext | undefined,
): Promise<void> {
  // As it was when the call came in.
  const session = ctx?.context.session?.session;
  if (!ctx || session?.activeOrganizationId !== organizationId) return;
  await ctx.context.internalAdapter.updateSession(session.token, {
    activeOrganizationId: organizationId,
  });
}
