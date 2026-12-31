import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '@oppenheimer/backend-core';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import {
  BOT_APPROVAL_REPOSITORY,
  BOT_FORM_REPOSITORY,
  BOT_QUESTION_REPOSITORY,
  BOT_STREAM,
} from '../../bots-chat.di-tokens';
import type { BotApprovalRepositoryPort } from '../../database/bot-approval.repository.port';
import type { BotFormRepositoryPort } from '../../database/bot-form.repository.port';
import type { BotQuestionRepositoryPort } from '../../database/bot-question.repository.port';
import { approvalResolved } from '../../domain/approvals/bot-approval.policy';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';

/**
 * The card a bot has waiting, of any kind: an approval, a card of questions
 * or a form. Writing to the bot instead of answering it retires it: the new
 * turn starts fresh, and nobody decided. A decision that lands first wins, and
 * this does nothing.
 */
@Injectable()
export class BotWaitingCardResolver {
  constructor(
    @Inject(BOT_APPROVAL_REPOSITORY) private readonly approvals: BotApprovalRepositoryPort,
    @Inject(BOT_QUESTION_REPOSITORY) private readonly questions: BotQuestionRepositoryPort,
    @Inject(BOT_FORM_REPOSITORY) private readonly forms: BotFormRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly clock: Clock,
  ) {}

  async retire(organizationId: OrganizationId, botId: BotId): Promise<void> {
    const now = this.clock.now().toDate();
    const approval = await this.approvals.findPending(organizationId, botId);
    if (approval.isSome()) {
      const card = approval.unwrap();
      card.expire(now);
      if (await this.approvals.saveTransition(card)) {
        await this.stream.publish(botId, {
          type: 'approval',
          approvalId: card.id,
          status: 'expired',
        });
        await this.stream.publish(botId, approvalResolved(card, 'expired'));
      }
    }
    const question = await this.questions.findPending(organizationId, botId);
    if (question.isSome()) {
      const card = question.unwrap();
      card.expire(now);
      if (await this.questions.saveTransition(card)) {
        await this.stream.publish(botId, {
          type: 'question',
          questionId: card.id,
          status: 'expired',
        });
      }
    }
    const form = await this.forms.findPending(organizationId, botId);
    if (form.isSome()) {
      const card = form.unwrap();
      card.expire(now);
      if (await this.forms.saveTransition(card)) {
        await this.stream.publish(botId, { type: 'form', formId: card.id, status: 'expired' });
      }
    }
  }
}
