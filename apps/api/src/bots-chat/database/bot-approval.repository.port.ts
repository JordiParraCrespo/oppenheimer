import type { AccessScope } from '@oppenheimer/backend-authz';
import type { KeysetCursor, KeysetPage } from '@oppenheimer/backend-ddd';
import type { BotApprovalStatus, BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import type { BotToolPermissionEntity } from '../domain/approvals/bot-tool-permission.entity';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';
import type { BotTurnEntity } from '../domain/turns/bot-turn.entity';

/** What a decision owes, written in the same transaction as the move itself. */
export interface BotApprovalEffects {
  /** The bot's turn that reports back, opened by the decision's event. */
  continuation?: { turn: BotTurnEntity; opening: BotMessageEntity };
  /** A no that stops the turn: its line in the chat, outside any turn, and no turn to report back. */
  line?: BotMessageEntity;
  /** A yes: the `run-approved-call` job, with who decided, by name, for the event. */
  runCall?: { by: string };
  /**
   * A yes that reaches past this call: the tool's Allow or a standing grant
   * (`BotApprovalEntity.standing`), written with the decision. A grant past
   * `maxGrants` is `BOTS_034`, and the decision is not written either.
   */
  standing?: { permission: BotToolPermissionEntity; maxGrants: number };
}

/** One approval of the workspace's, with the name of the bot that asked. */
export interface NamedBotApproval {
  approval: BotApprovalEntity;
  botName: string;
}

export interface BotApprovalRepositoryPort {
  /**
   * Stores a new pending approval, unless the bot already has a card
   * waiting, an approval or questions: then nothing is written, and the
   * answer is that card's line.
   */
  insertPending(approval: BotApprovalEntity): Promise<'inserted' | { waiting: string }>;

  /** One approval of a bot in the caller's workspace. */
  findOne(scope: AccessScope, botId: BotId, approvalId: string): Promise<Option<BotApprovalEntity>>;
  /** The worker's read: by id alone, the job carries nothing else it can trust. */
  findForRun(approvalId: string): Promise<Option<BotApprovalEntity>>;
  /** The bot's waiting approval, read by its workspace (a turn's tools, a new message). */
  findPending(organizationId: OrganizationId, botId: BotId): Promise<Option<BotApprovalEntity>>;
  /**
   * One page of a bot's approvals in the caller's workspace, newest first, at
   * most `limit`, after `after` when it is given.
   */
  findForBot(
    scope: AccessScope,
    botId: BotId,
    status: BotApprovalStatus | undefined,
    limit: number,
    after?: KeysetCursor,
  ): Promise<KeysetPage<BotApprovalEntity>>;

  /**
   * The caller's workspace's approvals in one status, across its bots, newest
   * first, at most `limit`; every one when `limit` is null, which only a
   * status bounded by the bots may ask (`pending`: one per bot at most,
   * `UQ_bot_approval_pending`).
   */
  findInWorkspace(
    scope: AccessScope,
    status: BotApprovalStatus,
    limit: number | null,
  ): Promise<BotApprovalEntity[]>;
  /** The caller's bots with a card pending, newest card first: what the sidebar asks, no card read. */
  findPendingBotIds(scope: AccessScope): Promise<string[]>;

  /**
   * One page of the workspace's approvals in one status, newest first, each
   * with its bot's name, and how many there are in all. No status is capped.
   */
  findWorkspacePage(
    scope: AccessScope,
    status: BotApprovalStatus,
    page: ListPageRequest,
  ): Promise<ListPage<NamedBotApproval>>;

  /**
   * Claims the one outside write of an approved call, committed before it is
   * sent. True for one caller only, ever: `false` means a worker already began
   * it (or the call ended), and it must not be sent again. The approval then
   * holds the claim, which is what lets it write the call's result.
   */
  startCall(approval: BotApprovalEntity, at: Date): Promise<boolean>;

  /**
   * Stores a move, conditioned on the status the approval was loaded in (and,
   * for a result, on there being none yet and on no claim but the one this
   * approval holds or was loaded with), with what it owes in the same
   * transaction: the turn that reports back, or the job that runs the call,
   * and the outcome it leaves in the bots' ledger (a call that fails after
   * its yes moves it on). Whether this write won: `false` means another got
   * there first, and nothing it owed was written.
   */
  saveTransition(
    approval: BotApprovalEntity,
    effects?: BotApprovalEffects,
    correlationId?: string | null,
  ): Promise<boolean>;
}
