import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { SlackChannelWatchResolver } from '../../application/slack-channel-watch.resolver';
import { SlackSignatureInvalidError } from '../../application/slack-errors.factory';
import { SlackLineResolver } from '../../application/slack-line.resolver';
import type { SlackAccountRepositoryPort } from '../../database/slack-account.repository.port';
import { SlackOwnerWroteDomainEvent } from '../../domain/events/slack-owner-wrote.domain-event';
import type { SlackAccountEntity } from '../../domain/slack-account.entity';
import { hashSlackOwnerCode } from '../../domain/slack-account.entity';
import {
  isLateSlackMessage,
  SLACK_LATE_LINE,
  SLACK_LINKED_LINE,
  SLACK_STOP_LINE,
  type SlackEvent,
  type SlackInboundAction,
  slackChallengeOf,
  slackInboundAction,
  slackMentionsToName,
  slackPayloadOf,
  slackTsPosition,
} from '../../domain/slack-inbound.policy';
import { isSlackSigned } from '../../domain/slack-signature.policy';
import { slackChatIdOf } from '../../domain/slack-text.policy';
import type { SlackSealerPort } from '../../infrastructure/slack-sealer.port';
import { SLACK_ACCOUNT_REPOSITORY, SLACK_SEALER } from '../../slack.di-tokens';
import { type ReceivedSlackEvent, ReceiveSlackEventCommand } from './receive-slack-event.command';

/**
 * One request to a bot's events address. Nothing in it is acted on before its
 * signature is checked against the app's signing secret, except Slack's
 * `url_verification`: Slack sends it when the app is created, before the
 * person has a secret to paste (or while the bot still has an older app's),
 * and the answer only echoes its challenge. A request signed wrong is refused
 * (`SLACK_008`); one for a bot with no app connected is answered with nothing.
 *
 * An event from the app's workspace is acted on (`slackInboundAction`): the
 * owner's message wakes the bot through `SlackOwnerWroteDomainEvent`, a `link`
 * code records the owner, and anyone else is ignored; a late one wakes nothing
 * (`isLateSlackMessage`) and gets `SLACK_LATE_LINE`. Those the owner's
 * message mentions are read by name, within a short deadline. Slack wants an
 * answer within three seconds, so the lines the app sends back are not
 * waited on. A message in a channel a routine watches goes to the hub
 * (`SlackChannelWatchResolver`).
 */
@CommandHandler(ReceiveSlackEventCommand)
export class ReceiveSlackEventCommandHandler
  implements ICommandHandler<ReceiveSlackEventCommand, ReceivedSlackEvent>
{
  constructor(
    @Inject(SLACK_ACCOUNT_REPOSITORY) private readonly accounts: SlackAccountRepositoryPort,
    @Inject(SLACK_SEALER) private readonly sealer: SlackSealerPort,
    private readonly lines: SlackLineResolver,
    private readonly watches: SlackChannelWatchResolver,
    private readonly clock: Clock,
  ) {}

  async execute(command: ReceiveSlackEventCommand): Promise<ReceivedSlackEvent> {
    const payload = slackPayloadOf(command.body);
    if (payload.type === 'url_verification') return slackChallengeOf(payload);
    const found = await this.accounts.findByBotForSystem(command.botId);
    if (found.isNone()) return {};
    const account = found.unwrap();
    const secret = this.sealer.open(account.sealedSigningSecret);
    const now = this.clock.now().toDate();
    if (!isSlackSigned(secret, command, now)) {
      throw new SlackSignatureInvalidError({ extensions: { botId: command.botId } });
    }
    if (payload.type !== 'event_callback' || payload.team_id !== account.teamId) return {};
    const event = (payload.event ?? {}) as SlackEvent;
    const { correlationId } = command.metadata;
    await this.watches.handOver(account, event, payload.event_id, correlationId, now);
    const names = await this.lines.namesOf(account, slackMentionsToName(account, event));
    const action = slackInboundAction(account, event, names);
    await this.act(account, action, correlationId, now);
    return {};
  }

  private async act(
    account: SlackAccountEntity,
    action: SlackInboundAction,
    correlationId: string | undefined,
    now: Date,
  ): Promise<void> {
    if (action.kind === 'link') {
      const usedCodeHash = hashSlackOwnerCode(action.code);
      if (!account.claimOwner(action.code, action.user, now)) return;
      if (!(await this.accounts.saveOwner(account, usedCodeHash))) return;
      this.lines.say(account, action.channel, null, SLACK_LINKED_LINE);
      return;
    }
    const position = action.kind === 'owner' ? slackTsPosition(action.ts) : null;
    if (action.kind !== 'owner' || !position || !account.isConnected) return;
    if (isLateSlackMessage(action.ts, now)) {
      return this.lines.say(account, action.channel, action.threadTs, SLACK_LATE_LINE);
    }
    await this.accounts.publish([
      new SlackOwnerWroteDomainEvent({
        aggregateId: account.id,
        reason: `the owner of bot ${account.botId}'s Slack app asked it (${action.command})`,
        metadata: { correlationId },
        organizationId: account.organizationId,
        userId: account.userId,
        botId: account.botId,
        channel: action.channel,
        chatId: slackChatIdOf(action.channel, action.threadTs),
        ts: action.ts,
        position,
        command: action.command,
        text: action.command === 'stop' ? '' : action.text,
        images: action.images,
        skippedFiles: action.skippedFiles,
      }),
    ]);
    if (action.command === 'stop')
      this.lines.say(account, action.channel, action.threadTs, SLACK_STOP_LINE);
  }
}
