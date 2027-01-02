import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { BotCappedInsertOutcome } from '../../bots/database/bot-memory-fact.repository.port';
import type { BotPermissionRuleEntity } from '../domain/approvals/bot-permission-rule.entity';

export interface BotPermissionRuleRepositoryPort {
  /** A bot's rules, oldest first, as its owner's workspace reads them. */
  findAll(scope: AccessScope, botId: BotId): Promise<BotPermissionRuleEntity[]>;
  /** The same, for a turn the worker runs in the bot's workspace. */
  findAllForTurn(organizationId: OrganizationId, botId: BotId): Promise<BotPermissionRuleEntity[]>;
  /** The rule, unless the bot already holds `max`: counted under a lock on the bot. */
  insert(rule: BotPermissionRuleEntity, max: number): Promise<BotCappedInsertOutcome>;
  /** Removes one rule; whether there was one to remove. */
  delete(scope: AccessScope, botId: BotId, ruleId: string): Promise<boolean>;
}
