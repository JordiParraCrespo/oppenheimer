import { Inject, Injectable } from '@nestjs/common';
import {
  type AccessScope,
  SCOPE_RESOLVER,
  type ScopeResolverPort,
} from '@oppenheimer/backend-authz';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { WorkspaceLookupPort } from '../../../organizations/application/workspace-lookup.port';
import { WORKSPACE_LOOKUP } from '../../../organizations/organizations.di-tokens';
import type { BotOwnerScopePort } from './bot-owner-scope.port';

/**
 * The scope a bot acts in: its owner's, in the bot's workspace, resolved fresh
 * each time and never cached. Two rules, held here once for every caller (a
 * turn's context, its tools, an approval being decided): the owner must still
 * be a member of the workspace, and the scope is never elevated (no platform
 * tier, no full-access bypass), so a bot can do exactly what its owner can now
 * and nothing once they leave.
 */
@Injectable()
export class BotOwnerScopeResolver implements BotOwnerScopePort {
  constructor(
    @Inject(SCOPE_RESOLVER) private readonly scopes: ScopeResolverPort,
    @Inject(WORKSPACE_LOOKUP) private readonly workspaces: WorkspaceLookupPort,
  ) {}

  async resolve(
    organizationId: OrganizationId,
    ownerUserId: UserId | null,
  ): Promise<AccessScope | null> {
    if (!ownerUserId) return null;
    if (!(await this.workspaces.isMember(organizationId, ownerUserId))) return null;
    return this.scopes.resolve({
      userId: ownerUserId,
      organizationId,
      isPlatformAdmin: false,
      hasFullAccess: false,
    });
  }
}
