import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { redactSecrets } from '../../../sessions/domain/transcript/session-transcript.policy';
import { SlackLineResolver } from '../../application/slack-line.resolver';
import type { SlackAccountRepositoryPort } from '../../database/slack-account.repository.port';
import { slackMessages, slackMrkdwn } from '../../domain/slack-text.policy';
import { SLACK_ACCOUNT_REPOSITORY } from '../../slack.di-tokens';
import { NotifySlackOwnerCommand } from './notify-slack-owner.command';

/**
 * Sends a bot's urgent notice to its owner, in the direct message of the
 * bot's own Slack app (posting to the owner's user id opens it), while the
 * app is connected and its owner linked. A secret in the words goes as
 * `[redacted]`, as every Slack reply does. Answers how many messages went:
 * none for a bot with no connected app or no linked owner.
 */
@CommandHandler(NotifySlackOwnerCommand)
export class NotifySlackOwnerCommandHandler
  implements ICommandHandler<NotifySlackOwnerCommand, number>
{
  constructor(
    @Inject(SLACK_ACCOUNT_REPOSITORY) private readonly accounts: SlackAccountRepositoryPort,
    private readonly lines: SlackLineResolver,
  ) {}

  async execute(command: NotifySlackOwnerCommand): Promise<number> {
    const found = await this.accounts.findOwnByBot(command.scope, command.botId);
    if (found.isNone()) return 0;
    const account = found.unwrap();
    const owner = account.ownerSlackUserId;
    if (!account.isConnected || !owner) return 0;
    let sent = 0;
    const { text } = redactSecrets(command.text);
    await this.lines.post(
      account,
      { channel: owner, threadTs: null },
      slackMessages(slackMrkdwn(text)),
      (count) => {
        sent = count;
      },
    );
    return sent;
  }
}
