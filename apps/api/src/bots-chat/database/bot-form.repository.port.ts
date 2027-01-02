import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';
import type { BotFormEntity } from '../domain/questions/bot-form.entity';
import type { BotTurnEntity } from '../domain/turns/bot-turn.entity';

export interface BotFormRepositoryPort {
  /**
   * Stores a new pending form, unless the bot already has a card waiting, of
   * any kind (a form, questions, an approval): then nothing is written, and
   * the answer is that card's line.
   */
  insertPending(form: BotFormEntity): Promise<'inserted' | { waiting: string }>;

  /** One form of a bot in the caller's workspace. */
  findOne(scope: AccessScope, botId: BotId, formId: string): Promise<Option<BotFormEntity>>;
  /** The bot's waiting form, read by its workspace (the chat, a new message). */
  findPending(organizationId: OrganizationId, botId: BotId): Promise<Option<BotFormEntity>>;
  /** The bots with a form pending, on the bots the scope may read. */
  findPendingBotIds(scope: AccessScope): Promise<string[]>;

  /**
   * Stores a move, conditioned on the status the form was loaded in, with
   * the turn that reports back in the same transaction. A move out of `pending`
   * writes its outcome to the bots' ledger with it. Whether this write
   * won: `false` means another got there first, and nothing was written.
   */
  saveTransition(
    form: BotFormEntity,
    continuation?: { turn: BotTurnEntity; opening: BotMessageEntity },
    correlationId?: string | null,
  ): Promise<boolean>;
}
