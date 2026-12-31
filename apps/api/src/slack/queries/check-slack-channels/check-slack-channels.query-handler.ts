import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { SlackNotConfiguredError } from '../../application/slack-errors.factory';
import type { SlackAccountRepositoryPort } from '../../database/slack-account.repository.port';
import type { SlackAccountEntity } from '../../domain/slack-account.entity';
import {
  type SlackChannelAccess,
  type SlackChannelCheck,
  type SlackChannelsCheck,
  slackChannelAccess,
} from '../../domain/slack-channel-watch.policy';
import { slackTokenRefusal } from '../../domain/slack-refusal.policy';
import type { SlackSealerPort } from '../../infrastructure/slack-sealer.port';
import type { SlackWebApiPort } from '../../infrastructure/slack-web-api.port';
import { SLACK_ACCOUNT_REPOSITORY, SLACK_SEALER, SLACK_WEB_API } from '../../slack.di-tokens';
import { CheckSlackChannelsQuery } from './check-slack-channels.query';

/**
 * Each channel as the bot's app sees it, one `conversations.info` a channel,
 * in order. A bot with no app in the workspace, or one whose token Slack
 * refused, reads every channel so without asking Slack; a refusal while
 * asking is read as what it says (`slackTokenRefusal`: a refused token, or a
 * missing scope, which the app goes on without) and changes nothing on the
 * account: an answer or a reaction Slack refuses is what marks it revoked.
 * Slack down or slow is thrown, for the caller to answer or retry, and so is a
 * server with no key to open the token (`SLACK_003`).
 */
@QueryHandler(CheckSlackChannelsQuery)
export class CheckSlackChannelsQueryHandler
  implements IQueryHandler<CheckSlackChannelsQuery, SlackChannelsCheck>
{
  constructor(
    @Inject(SLACK_ACCOUNT_REPOSITORY) private readonly accounts: SlackAccountRepositoryPort,
    @Inject(SLACK_SEALER) private readonly sealer: SlackSealerPort,
    @Inject(SLACK_WEB_API) private readonly slack: SlackWebApiPort,
  ) {}

  async execute(query: CheckSlackChannelsQuery): Promise<SlackChannelsCheck> {
    const found = await this.accounts.findByBotForSystem(query.botId);
    const account = found.isSome() ? found.unwrap() : null;
    if (!account || account.organizationId !== query.organizationId) {
      return { accountId: null, channels: everyChannel(query.channels, 'no_app') };
    }
    if (!account.isConnected) {
      return { accountId: account.id, channels: everyChannel(query.channels, 'revoked') };
    }
    if (!this.sealer.isConfigured()) throw new SlackNotConfiguredError();
    const channels: SlackChannelCheck[] = [];
    for (const channel of query.channels) channels.push(await this.check(account, channel));
    return { accountId: account.id, channels };
  }

  private async check(account: SlackAccountEntity, channel: string): Promise<SlackChannelCheck> {
    const access = {
      botToken: this.sealer.open(account.sealedBotToken),
      bucket: `app:${account.teamId}:${account.botUserId}`,
    };
    try {
      const info = await this.slack.channel(access, channel);
      return { channel, name: info?.name ?? null, access: slackChannelAccess(info) };
    } catch (error) {
      const refusal = error instanceof AppError ? slackTokenRefusal('read_channel', error) : null;
      if (!refusal) throw error;
      return { channel, name: null, access: refusal };
    }
  }
}

function everyChannel(
  channels: readonly string[],
  access: SlackChannelAccess,
): SlackChannelCheck[] {
  return channels.map((channel) => ({ channel, name: null, access }));
}
