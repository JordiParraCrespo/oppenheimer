import type { AccessScope } from '@oppenheimer/backend-authz';
import { describeError } from '@oppenheimer/backend-core';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ChannelTurnLine } from '../domain/channels/bot-channel-turn.policy';
import type { SummarizableMessage } from '../domain/memory/bot-summary.policy';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';

/**
 * Postgres refused what a line's steps hold (an SQLSTATE class 22 data
 * exception), not the write itself: what `saveSteps` throws then, so the
 * turn can fail that call alone (#728).
 */
export class UnstorableStepsError extends Error {
  constructor(cause: unknown) {
    super(describeError(cause), { cause });
    this.name = 'UnstorableStepsError';
  }
}

/**
 * The turn a message belongs to is no longer stored: deleted under its
 * worker, with its bot or its workspace (`FK_bot_message_turn`). What
 * `insert` throws then, so the turn ends with them rather than failing as a
 * write of ours Postgres refused.
 */
export class TurnGoneError extends Error {
  constructor(cause: unknown) {
    super('The turn is no longer stored', { cause });
    this.name = 'TurnGoneError';
  }
}

export interface BotMessageRepositoryPort {
  /**
   * Stores a message of a running turn; a user or assistant message also
   * becomes the bot's last message, for the sidebar. Throws `TurnGoneError`
   * when the turn has been deleted.
   */
  insert(message: BotMessageEntity): Promise<void>;
  /**
   * Stores a line keyed by what reported it (its id is the event's) once,
   * however often it is delivered, at its own `createdAt`, and only while its
   * bot exists; whether this call stored it.
   */
  insertOnce(message: BotMessageEntity): Promise<boolean>;
  /**
   * An activity line's steps, as they grow. Throws `UnstorableStepsError`
   * when Postgres refuses what they hold; any other failure as it came.
   */
  saveSteps(message: BotMessageEntity): Promise<void>;
  /** One message of a bot in the caller's workspace, in any of its conversations. */
  findOne(scope: AccessScope, botId: BotId, messageId: string): Promise<Option<BotMessageEntity>>;
  /** Writes the reaction this copy set, yours (`react`) or the bot's (`reactAsBot`), and nothing else. */
  saveReaction(message: BotMessageEntity): Promise<void>;
  /**
   * Writes what a message says now, the images it carries and what it still
   * has to read (`BotMessageEntity.read`), claiming the images it gained
   * (stored by no person, carried by nothing yet) in the same transaction.
   */
  saveReading(message: BotMessageEntity): Promise<void>;
  /**
   * A steer the running turn took (`BotTurnRepositoryPort.takeSteers`), put
   * where the turn delivered it: at `position`, as of `at`, which is what
   * the chat orders it by. Only while it is still that turn's.
   */
  placeSteer(
    turn: { organizationId: OrganizationId; id: string },
    steer: { messageId: string; position: number },
    at: Date,
  ): Promise<void>;
  /**
   * Takes back words a turn stored (`messageIds`, its own assistant
   * messages): a turn that ended quiet keeps none. The sidebar's line goes
   * back to the bot's last words that remain, or to none.
   */
  removeTurnWords(
    turn: { organizationId: OrganizationId; id: string; botId: BotId },
    messageIds: readonly string[],
  ): Promise<void>;
  /**
   * A conversation's newest `limit` messages, oldest first: the console
   * chat's when `conversationId` is the bot's id. With `beforeId`, the
   * newest `limit` older than that message (by when it was written, then
   * its place in its turn, then id); none when it is not this
   * conversation's.
   */
  findConversation(
    scope: AccessScope,
    conversationId: string,
    limit: number,
    beforeId?: string | null,
  ): Promise<BotMessageEntity[]>;
  /**
   * The person's and the bot's messages whose words match `query`
   * (Postgres web-search syntax over the `simple` configuration, so no
   * language is assumed), best matches first, then newest; up to `limit`.
   * Activity lines and events are not searched. One conversation's.
   */
  search(
    scope: AccessScope,
    conversationId: string,
    query: string,
    limit: number,
  ): Promise<BotMessageEntity[]>;
  /** How many messages a conversation holds in all: yours, the bot's and events, not activity lines. */
  countConversation(scope: AccessScope, conversationId: string): Promise<number>;
  /**
   * How many blocks of text each of these turns has stored, in all: its
   * assistant messages with words (an image the bot showed has none). A
   * running turn's streamed text is numbered by it, and a long turn's
   * first blocks can fall outside the conversation's window.
   */
  countTextBlocks(scope: AccessScope, turnIds: readonly string[]): Promise<Map<string, number>>;
  /**
   * One page of a whole conversation for an export, oldest first: up to
   * `limit` messages after `after` (the last of the page before; null from
   * the start).
   */
  findExportPage(
    scope: AccessScope,
    conversationId: string,
    after: BotMessageEntity | null,
    limit: number,
  ): Promise<BotMessageEntity[]>;
  /** The message that opened a turn: what you sent it, or the event Oppenheimer told it. */
  findOpening(organizationId: OrganizationId, turnId: string): Promise<Option<BotMessageEntity>>;
  /** A turn's own text, in the order the bot wrote it: what an ask's answer is drawn from. */
  findTurnTexts(organizationId: OrganizationId, turnId: string): Promise<string[]>;
  /**
   * A turn's texts and activity lines, in order: what a channel turn's end
   * reads to send what it has not sent yet (`unsentTexts`).
   */
  findTurnLines(organizationId: OrganizationId, turnId: string): Promise<ChannelTurnLine[]>;
  /** Whether a turn called any tool: what a goal counts as progress (`BotGoalEntity.account`). */
  turnCalledTools(organizationId: OrganizationId, turnId: string): Promise<boolean>;
  /**
   * What a turn reads back: its conversation's newest `limit` messages
   * before `turnId`'s and after the message `afterMessageId` (the summary's
   * cutoff; null for none), oldest first. Activity lines are not read.
   */
  findHistory(
    organizationId: OrganizationId,
    conversationId: string,
    turnId: string,
    afterMessageId: string | null,
    limit: number,
    /**
     * Only what contacts' turns said and were told: a contact's turn never
     * reads the owner's own turns, even in a chat that was once the owner's.
     */
    contactsOnly?: boolean,
  ): Promise<BotMessageEntity[]>;
  /**
   * What a dream checks the memory against: the bot's newest `limit`
   * messages, oldest first, activity lines and contacts' turns left out, so
   * nothing a contact wrote or was told becomes the owner's memory.
   */
  findRecent(
    organizationId: OrganizationId,
    botId: BotId,
    limit: number,
  ): Promise<BotMessageEntity[]>;
  /**
   * What the summary does not cover yet: the console chat's oldest `limit` messages
   * after `afterMessageId` (null for all of them), oldest first, activity
   * lines left out, each with whether its turn has ended.
   */
  findUncovered(
    organizationId: OrganizationId,
    botId: BotId,
    afterMessageId: string | null,
    limit: number,
  ): Promise<SummarizableMessage[]>;
}
