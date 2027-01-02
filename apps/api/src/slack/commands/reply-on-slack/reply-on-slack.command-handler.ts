import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError, Clock } from '@oppenheimer/backend-core';
import { redactSecrets } from '../../../sessions/domain/transcript/session-transcript.policy';
import { SlackBotAppResolver } from '../../application/slack-bot-app.resolver';
import { SlackLineResolver } from '../../application/slack-line.resolver';
import type { SlackAccountRepositoryPort } from '../../database/slack-account.repository.port';
import { SlackErrors } from '../../domain/slack.errors';
import { slackTokenRefusal } from '../../domain/slack-refusal.policy';
import { slackMessages, slackMrkdwn, slackThreadOf } from '../../domain/slack-text.policy';
import { SLACK_ACCOUNT_REPOSITORY } from '../../slack.di-tokens';
import { ReplyOnSlackCommand } from './reply-on-slack.command';

/**
 * Sends a bot's answer in the thread it was asked in, in Slack's markdown and
 * cut to Slack's length, while the app is connected and still this bot's.
 * Everyone in a channel reads its threads, so a secret in the words (a token,
 * a key, a password as the session transcript finds them) goes as
 * `[redacted]`; the console keeps the words as written. Otherwise nothing
 * goes (it was disconnected while the turn ran). An app Slack lets post no
 * more, its token refused or without the scope for it (`slackTokenRefusal`), is
 * marked `revoked`, so its settings say why the bot went quiet. Answers how
 * many messages went.
 */
@CommandHandler(ReplyOnSlackCommand)
export class ReplyOnSlackCommandHandler implements ICommandHandler<ReplyOnSlackCommand, number> {
  constructor(
    @Inject(SLACK_ACCOUNT_REPOSITORY) private readonly accounts: SlackAccountRepositoryPort,
    private readonly apps: SlackBotAppResolver,
    private readonly lines: SlackLineResolver,
    private readonly clock: Clock,
  ) {}

  async execute(command: ReplyOnSlackCommand): Promise<number> {
    const thread = slackThreadOf(command.chatId);
    if (!thread) return 0;
    const account = await this.apps.answering(
      command.organizationId,
      command.accountId,
      command.botId,
    );
    if (!account) return 0;
    let sent = 0;
    try {
      const { text } = redactSecrets(command.text);
      await this.lines.post(account, thread, slackMessages(slackMrkdwn(text)), (count) => {
        sent = count;
      });
    } catch (error) {
      if (error instanceof AppError && slackTokenRefusal('post', error) === 'revoked') {
        account.revoke(
          error.detail ?? SlackErrors.TOKEN_REFUSED.message,
          this.clock.now().toDate(),
        );
        await this.accounts.saveStatus(account);
      }
      if (sent === 0) throw error;
    }
    return sent;
  }
}
