import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler, QueryBus } from '@nestjs/cqrs';
import { AppError, Clock } from '@oppenheimer/backend-core';
import { WHATSAPP_CHAT_GRANTS_MAX } from '@oppenheimer/shared';
import { FindBotQuery } from '../../../bots/queries/find-bot/find-bot.query';
import { WhatsappChatRoutesResolver } from '../../application/whatsapp-chat-routes.resolver';
import {
  WhatsappChatNotFoundError,
  WhatsappChatNotGrantableError,
  WhatsappGrantLimitReachedError,
  WhatsappOwnerNotConfirmedError,
} from '../../application/whatsapp-errors.factory';
import type { WhatsappChatGrantRepositoryPort } from '../../database/whatsapp-chat-grant.repository.port';
import {
  type WhatsappRouteRefusal,
  whatsappRouteChanges,
} from '../../domain/whatsapp-chat-route.policy';
import { WHATSAPP_CHAT_GRANT_REPOSITORY } from '../../whatsapp.di-tokens';
import { RouteWhatsappChatsCommand } from './route-whatsapp-chats.command';

/**
 * Who answers a set of a number's chats, from Settings or a bot's page: no
 * one (each chat's grant removed), the number's default, or one of the
 * caller's bots (each chat allowed if it was not, with that bot). Only once
 * the owner's own number is confirmed (`WHATSAPP_015`); only chats Settings
 * lists (`WHATSAPP_010`), never the owner's own nor the number's
 * (`WHATSAPP_017`); never past the number's limit (`WHATSAPP_018`). The bot is
 * read as the caller, so another person's is not found (`BOTS_001`). The
 * chats are written together, all or none: a chat allowed meanwhile by a bot
 * keeps that grant, with this route's bot.
 */
@CommandHandler(RouteWhatsappChatsCommand)
export class RouteWhatsappChatsCommandHandler
  implements ICommandHandler<RouteWhatsappChatsCommand, void>
{
  constructor(
    private readonly routes: WhatsappChatRoutesResolver,
    @Inject(WHATSAPP_CHAT_GRANT_REPOSITORY)
    private readonly grants: WhatsappChatGrantRepositoryPort,
    private readonly queryBus: QueryBus,
    private readonly clock: Clock,
  ) {}

  async execute(command: RouteWhatsappChatsCommand): Promise<void> {
    const { scope, route, botId } = command;
    const { account, rows } = await this.routes.byIds(scope, command.accountId, command.chatIds);
    if (!account.ownerPhone) throw new WhatsappOwnerNotConfirmedError();
    if (route === 'bot' && botId) await this.queryBus.execute(new FindBotQuery({ scope, botId }));
    const of = { organizationId: account.organizationId, accountId: account.id };
    const changes = whatsappRouteChanges(
      account,
      rows,
      command.chatIds,
      route,
      botId,
      this.clock.now().toDate(),
    );
    if ('kind' in changes) throw refusalOf(changes);
    const outcome = await this.grants.route(of, changes, WHATSAPP_CHAT_GRANTS_MAX);
    if (outcome === 'limit_reached') throw new WhatsappGrantLimitReachedError();
  }
}

function refusalOf(refusal: WhatsappRouteRefusal): AppError {
  switch (refusal.kind) {
    case 'unknown':
      return new WhatsappChatNotFoundError({
        detail: `The number has not seen the chat ${refusal.chatId}.`,
      });
    case 'not_routable':
      return new WhatsappChatNotGrantableError({
        detail:
          'Your own chat with the number is always yours, and the number cannot talk to itself.',
      });
  }
}
