import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '@oppenheimer/backend-core';
import type { Scope } from '@oppenheimer/shared';
import type { BotEntity } from '../../../bots/domain/bot.entity';
import { BOT_APPROVAL_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotApprovalRepositoryPort } from '../../database/bot-approval.repository.port';
import type { BotApprovalEntity } from '../../domain/approvals/bot-approval.entity';
import { callSettlesAt } from '../../domain/approvals/bot-approval.policy';
import { causeOf } from '../../domain/messages/bot-step-cause.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { BotTurnBudget } from '../../domain/turns/bot-turn-budget.policy';
import {
  type BotToolCallContext,
  type BotToolResult,
  toolError,
  withFixAsked,
} from '../tools/bot-tool.factory';
import { BotToolboxFactory } from '../tools/bot-toolbox.factory';
import { BotOwnerScopeResolver } from '../turns/bot-owner-scope.resolver';
import { BotApprovalRequestFactory } from './bot-approval-request.factory';
import { BotOwnerPermissionsResolver } from './bot-owner-permissions.resolver';
import { BotPermissionsResolver } from './bot-permissions.resolver';

/** How long an approved call may run inside its job. */
const APPROVED_CALL_TIMEOUT_MS = 60_000;

/**
 * What an approved call answers: the stored tool, run with
 * the stored input as the bot's owner, whose scope is resolved now, not when
 * the card was raised; an owner who left the workspace runs nothing.
 * `granted` is what both the asking turn's and the deciding credential's
 * scopes cover (null: a browser session on both sides). The context it runs
 * with has no requester, so the call cannot put itself on another card; a call
 * the host refused over a switch has that switch asked for afterwards
 * (`BotToolboxFactory.requestFix`), so a yes is never a dead end.
 *
 * A write that takes no key (a GitHub comment) is claimed on the approval and
 * committed before it is sent, so it is sent at most once. A later attempt
 * that finds the claim never sends: while the first may still be waiting on
 * its answer it says when to come back, and after that the call ends as one
 * nobody confirmed. This is at most once, not exactly once: a worker that dies
 * between the claim and the send leaves a comment that was never posted, and
 * the answer says it may or may not be there.
 */
@Injectable()
export class BotApprovedCallResolver {
  constructor(
    private readonly owners: BotOwnerScopeResolver,
    private readonly toolbox: BotToolboxFactory,
    private readonly permissions: BotOwnerPermissionsResolver,
    private readonly settings: BotPermissionsResolver,
    @Inject(BOT_APPROVAL_REPOSITORY) private readonly approvals: BotApprovalRepositoryPort,
    private readonly cards: BotApprovalRequestFactory,
    private readonly clock: Clock,
  ) {}

  async resolve(
    bot: BotEntity,
    approval: BotApprovalEntity,
    granted: readonly Scope[] | null,
    timeZone: string | null,
  ): Promise<BotToolResult | { comeBackAt: Date }> {
    // Before anything that could refuse the call: "not run" would be untrue of one that was sent.
    if (approval.callStartedAt) {
      const settlesAt = callSettlesAt(approval.callStartedAt);
      return settlesAt > this.clock.now().toDate()
        ? { comeBackAt: settlesAt }
        : toolError(promptText('github/tools.comment-unconfirmed'), causeOf('commentUnconfirmed'));
    }
    const owner = await this.owners.resolve(bot.organizationId, bot.createdByUserId);
    if (!owner) {
      return toolError(promptText('core/tools-toolbox.resolve-content'), causeOf('ownerGone'));
    }
    // The tool turns whatever it catches into an answer, so a claim that failed is kept here.
    const claim: { comeBackAt?: Date; failure?: { error: unknown } } = {};
    const startWrite = async () => {
      const at = this.clock.now().toDate();
      const claimed = await this.approvals.startCall(approval, at).catch((error: unknown) => {
        claim.failure = { error };
        throw error;
      });
      if (claimed) return;
      claim.comeBackAt = callSettlesAt(at);
      // allow(plain-error): stops the tool, which catches it; `claim.comeBackAt` is the answer
      throw new Error('Another worker began this call');
    };
    const context: BotToolCallContext = {
      owner,
      organizationId: bot.organizationId,
      botId: bot.id,
      // Decided in the console, where its result is reported.
      conversationId: bot.id,
      turnId: approval.turnId,
      homeHostId: bot.homeHostId,
      timeZone: timeZone ?? 'UTC',
      permission: bot.permission,
      budget: new BotTurnBudget(),
      clock: this.clock,
      credentialScopes: granted,
    };
    const held = () => this.permissions.heldScopes(owner);
    const permissions = await this.settings.forBot(bot.organizationId, bot.id);
    const answer = await this.toolbox.runApproved(
      { ...context, approvalId: approval.id, startWrite },
      granted,
      held,
      { tool: approval.tool, input: approval.input },
      AbortSignal.timeout(APPROVED_CALL_TIMEOUT_MS),
      { preset: bot.permission, permissions },
    );
    if (claim.comeBackAt) return { comeBackAt: claim.comeBackAt };
    // Nothing was sent: the queue's next attempt claims it again.
    if (claim.failure) throw claim.failure.error;
    const { result } = await withFixAsked(answer, (fix) =>
      this.toolbox.requestFix(fix, { ...context, permissions, approvals: this.cards }, held),
    );
    return result;
  }
}
