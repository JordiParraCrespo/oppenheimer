import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { BotToolPermissionEntity } from '../domain/approvals/bot-tool-permission.entity';

export interface BotToolPermissionRepositoryPort {
  /** A bot's settings and grants, newest first, as its owner's workspace reads them. */
  findAll(scope: AccessScope, botId: BotId): Promise<BotToolPermissionEntity[]>;
  /** The same, for a turn the worker runs in the bot's workspace. */
  findAllForTurn(organizationId: OrganizationId, botId: BotId): Promise<BotToolPermissionEntity[]>;
  /** The tool's own decision, replacing the one it had. `missing` when the bot is gone. */
  setDecision(permission: BotToolPermissionEntity): Promise<'saved' | 'missing'>;
  /** Drops the tool's own decision: it follows the preset again. */
  clearDecision(organizationId: OrganizationId, botId: BotId, tool: string): Promise<void>;
  /**
   * Writes `permissions` in place of every decision `tools` had, all or none:
   * a tool with no permission among them follows the preset again. Grants
   * stay. `missing` when the bot is gone.
   */
  replaceDecisions(
    bot: { organizationId: OrganizationId; botId: BotId },
    tools: readonly string[],
    permissions: readonly BotToolPermissionEntity[],
  ): Promise<'saved' | 'missing'>;
  /** Removes one grant; whether there was one to remove. */
  deleteGrant(scope: AccessScope, botId: BotId, grantId: string): Promise<boolean>;
}
