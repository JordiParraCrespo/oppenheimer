import type { AccessScope } from '@oppenheimer/backend-authz';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

/** The scope a bot acts in: its owner's, in the bot's workspace, as it is now. */
export interface BotOwnerScopePort {
  /** Null when the bot has no owner, or they are no longer a member. */
  resolve(organizationId: OrganizationId, ownerUserId: UserId | null): Promise<AccessScope | null>;
}
