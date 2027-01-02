import { Injectable, Logger } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { loggedError } from '@oppenheimer/backend-core';
import type { BotId, BotUrgentChannel } from '@oppenheimer/shared';
import type { BotEntity } from '../../../../../bots/domain/bot.entity';
import { FindBotQuery } from '../../../../../bots/queries/find-bot/find-bot.query';
import { NotifySlackOwnerCommand } from '../../../../../slack/commands/notify-slack-owner/notify-slack-owner.command';
import { NotifyTelegramOwnerCommand } from '../../../../../telegram/commands/notify-telegram-owner/notify-telegram-owner.command';
import { NotifyWhatsappOwnerCommand } from '../../../../../whatsapp/commands/notify-whatsapp-owner/notify-whatsapp-owner.command';

/** Where an urgent notice went besides the Inbox, or why it went nowhere else. */
export type BotUrgentNoticeOutcome =
  | { kind: 'sent'; channel: BotUrgentChannel }
  | { kind: 'off' }
  | { kind: 'unreachable'; channel: BotUrgentChannel };

/**
 * Sends a bot's urgent notice to its owner's own chat on the channel its
 * settings chose (`urgentNoticesTo`), through that
 * channel's module, which sends only where this bot answers the owner. The
 * Inbox line is the caller's and stands whatever this answers: a channel that
 * did not take it is `unreachable`, never a failed notice.
 */
@Injectable()
export class BotUrgentNoticeResolver {
  private readonly logger = new Logger(BotUrgentNoticeResolver.name);

  constructor(
    private readonly queries: QueryBus,
    private readonly commands: CommandBus,
  ) {}

  async send(owner: AccessScope, botId: BotId, text: string): Promise<BotUrgentNoticeOutcome> {
    const bot = await this.queries.execute<FindBotQuery, BotEntity>(
      new FindBotQuery({ scope: owner, botId }),
    );
    const channel = bot.urgentNoticesTo;
    if (!channel) return { kind: 'off' };
    const command = noticeCommand(channel, { scope: owner, botId, text });
    try {
      const sent = await this.commands.execute<typeof command, number>(command);
      return sent > 0 ? { kind: 'sent', channel } : { kind: 'unreachable', channel };
    } catch (error) {
      this.logger.warn({
        message: 'An urgent notice was not sent to its channel',
        botId,
        channel,
        error: loggedError(error),
      });
      return { kind: 'unreachable', channel };
    }
  }
}

function noticeCommand(
  channel: BotUrgentChannel,
  notice: { scope: AccessScope; botId: BotId; text: string },
) {
  switch (channel) {
    case 'telegram':
      return new NotifyTelegramOwnerCommand(notice);
    case 'whatsapp':
      return new NotifyWhatsappOwnerCommand(notice);
    case 'slack':
      return new NotifySlackOwnerCommand(notice);
  }
}
