import type { AccessScope } from '@oppenheimer/backend-authz';

/** The scope a bot acts in: its owner's, in the bot's workspace, as it is now. */
export interface BotOwnerScopePort {
  /** Null when the bot has no owner, or they are no longer a member. */
  resolve(organizationId: string, ownerUserId: string | null): Promise<AccessScope | null>;
}
