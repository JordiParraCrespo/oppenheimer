import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotId, BotPermission, HostId, OrganizationId, UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotEntity } from '../domain/bot.entity';
import type { BotDocumentEntity } from '../domain/documents/bot-document.entity';
import type { BotSkillEntity } from '../domain/skills/bot-skill.entity';

/**
 * `missing`: the bot, or for a duplicate the bot it copies, was deleted between the read and the write. `group-missing`: so was its new group.
 * `taken`: a creation's idempotency key already made a bot, so this one wrote nothing.
 * `creator-changed`: the bot creating it was deleted, or its level changed, since it was checked.
 */
export type BotWriteOutcome = 'saved' | 'missing' | 'group-missing' | 'taken' | 'creator-changed';

/** The channel setting that keeps a bot from being deleted: the bot answers there. */
export type BotDeleteBinding = 'telegram' | 'whatsapp';

/** The creating bot as the caller checked it: the write holds only while it is still so. */
export interface BotCreatorCheck {
  botId: BotId;
  permission: BotPermission;
}

/** What a creation writes besides the bot and its documents. */
export interface BotInsertOptions {
  creator?: BotCreatorCheck;
  /** A duplicate's copies of its source's skills, already made for it. */
  skills?: readonly BotSkillEntity[];
  /**
   * A duplicate's source, in the same workspace: what other modules keep for it
   * (the chat's tool decisions and approval rules) is copied through
   * `BotsModule.contributeCopy`.
   */
  copyOf?: string;
}

/** What a list of bots narrows to: a name holding `q`, some ids, some names, one person's bots. */
export interface BotListFilter {
  q?: string;
  ids?: readonly string[];
  /** Bots whose name is one of these, compared as `comparableBotName` compares them. */
  names?: readonly string[];
  createdByUserId?: UserId;
}

/** One page of the bots, and how many the filter keeps in all. */
export interface BotListPage {
  items: BotEntity[];
  total: number;
}

/** By name as `comparableBotName` writes it: the bot that is the only one of that name. */
export type SoleBotsByName = ReadonlyMap<string, { id: BotId; name: string }>;

/**
 * Reads take an {@link AccessScope}; writes take a bot the caller already read
 * through one. A write that moves a bot renumbers its group in the same
 * transaction, under a lock on the group's rows.
 */
export interface BotRepositoryPort {
  /**
   * The workspace's bots in the Employees order, which every list of them
   * draws: the groups by position, then Ungrouped; by position in each. Read
   * whole, in one statement, for the names a workspace-wide answer shows: 10 ms
   * at 1,000 bots, 81 ms at 10,000, growing with them and nothing else.
   */
  findAll(scope: AccessScope): Promise<BotEntity[]>;
  /**
   * One page of the bots `filter` keeps, in the same order, `offset` rows in:
   * the Employees list, a picker's matches, the bots a tool names by id.
   */
  findPage(
    scope: AccessScope,
    filter: BotListFilter,
    offset: number,
    limit: number,
  ): Promise<BotListPage>;
  /**
   * Of `names`, compared as `comparableBotName` compares them, those that are
   * exactly one of `createdByUserId`'s bots. A name of none, or of several, is
   * left out. One statement, answering at most a row a name however many bots
   * share one, so the caller bounds `names` and nothing else.
   */
  findSoleByNames(
    scope: AccessScope,
    names: readonly string[],
    createdByUserId: UserId,
  ): Promise<SoleBotsByName>;
  /** `None` for a missing or out-of-scope bot. */
  findOneById(scope: AccessScope, id: string): Promise<Option<BotEntity>>;
  /**
   * The workspace's bot, for a turn the worker runs: the workspace is the
   * turn's, and no person is asking. `None` for a bot of another workspace.
   */
  findForTurn(organizationId: OrganizationId, botId: BotId): Promise<Option<BotEntity>>;
  /**
   * The bot whose home host is `hostId`, for what that host reports of its
   * home; `None` for a bot whose home is elsewhere, so a host speaks for no
   * other host's bots.
   */
  findForHomeHost(hostId: HostId, botId: BotId): Promise<Option<BotEntity>>;
  /** The bot a creation with this idempotency key made; `None` when none did. */
  findOneByIdempotencyKey(scope: AccessScope, key: string): Promise<Option<BotEntity>>;
  /** Every bot name in the workspace, to number a new one. */
  namesIn(scope: AccessScope): Promise<string[]>;
  /** Every bot of the workspace by id, with its name and nothing else of it. */
  namesById(scope: AccessScope): Promise<ReadonlyMap<string, string>>;
  /**
   * The bot, last in its group, with its first documents and their first
   * revisions; `taken`, writing nothing, when its idempotency key already made one.
   * With `creator`, the creating bot's row is locked for the write and must
   * still hold the level checked; `creator-changed`, writing nothing, when not.
   * A duplicate's `skills`, and with `copyOf` what other modules copy from the
   * source (its own tool decisions and approval rules), are written with it in the same transaction,
   * so the copy never exists asking less than its source does; `missing`, writing nothing,
   * when the source was deleted meanwhile.
   */
  insert(
    bot: BotEntity,
    documents: readonly BotDocumentEntity[],
    options?: BotInsertOptions,
  ): Promise<BotWriteOutcome>;
  save(bot: BotEntity): Promise<BotWriteOutcome>;
  /** Its chat read as of now (`acknowledgedAt`); false for a missing or out-of-scope bot. */
  acknowledge(scope: AccessScope, id: string): Promise<boolean>;
  /**
   * The bot, its documents, their history and its memory; nothing deleted,
   * and the channel that holds it, while it answers on a Telegram bot
   * (`FK_telegram_account_answering_bot`), is a WhatsApp number's default
   * (`FK_whatsapp_account_answering_bot`) or answers in a chat a number
   * allows (`FK_whatsapp_chat_grant_bot`).
   */
  delete(bot: BotEntity): Promise<'deleted' | { boundTo: BotDeleteBinding }>;
}

/** What another module may read of the bots to name them: names, never a bot. */
export type BotNameReader = Pick<BotRepositoryPort, 'namesById'>;

/** What the chat reads a bot by when the worker runs a turn of its own. */
export type BotTurnReader = Pick<BotRepositoryPort, 'findForTurn'>;

/** What the chat reads a bot by when the host of its home reports a job. */
export type BotHomeReader = Pick<BotRepositoryPort, 'findForHomeHost'>;
