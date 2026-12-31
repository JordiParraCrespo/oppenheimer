import type { AccessScope } from '@oppenheimer/backend-authz';
import type { AggregateID, DomainEvent } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { SlackAccountEntity } from '../domain/slack-account.entity';

/**
 * A Slack app is its bot's maker's: every scoped read is of the caller's own,
 * in their workspace. Slack's events arrive as nobody, so those reads are by
 * the bot the events address.
 */
export interface SlackAccountRepositoryPort {
  /** The caller's own Slack apps, oldest first. */
  findAllOwn(scope: AccessScope): Promise<SlackAccountEntity[]>;
  /** One page of them, only one bot's when `botId` names it, and how many there are in all. */
  findOwnPage(
    scope: AccessScope,
    filter: { botId?: BotId },
    page: ListPageRequest,
  ): Promise<ListPage<SlackAccountEntity>>;
  /** One of the caller's own; someone else's is none. */
  findOwnById(scope: AccessScope, id: string): Promise<Option<SlackAccountEntity>>;
  /** The caller's own app for one of their bots. */
  findOwnByBot(scope: AccessScope, botId: BotId): Promise<Option<SlackAccountEntity>>;
  /** A bot's app, whoever's: for the events Slack sends it. */
  findByBotForSystem(botId: BotId): Promise<Option<SlackAccountEntity>>;
  /** An app by its id, whoever's: for the answer its owner's bot owes them. */
  findByIdForSystem(
    organizationId: OrganizationId,
    id: string,
  ): Promise<Option<SlackAccountEntity>>;
  /**
   * Inserts a new app, or writes new credentials over the bot's one, which
   * keeps its id and becomes the caller's. As the row has them, its owner stays
   * while it is the same Slack app and the same person's, and its open code
   * while it is the same person's; both are forgotten otherwise. Answers the app's id, or `taken` when the Slack app is another bot's.
   */
  put(account: SlackAccountEntity): Promise<{ id: AggregateID } | 'taken'>;
  /**
   * Writes that Slack refused the token (`revoke`) and stages what that owes,
   * only while the app is connected on that token: a second refusal, or one of
   * a token replaced meanwhile, changes nothing.
   */
  saveStatus(account: SlackAccountEntity): Promise<void>;
  /** Writes the open `link` code, and nothing else. */
  saveOwnerLink(account: SlackAccountEntity): Promise<void>;
  /**
   * Writes the owner a `link` code recorded, only while the code it used is
   * still the open one: two racing record one owner. Answers whether this one did.
   */
  saveOwner(account: SlackAccountEntity, usedCodeHash: string): Promise<boolean>;
  /** Stages the events in a transaction of their own: what an event from Slack owes. */
  publish(events: readonly DomainEvent[]): Promise<void>;
  delete(account: SlackAccountEntity): Promise<void>;
}
