import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { WhatsappChatRoutesResolver } from '../../application/whatsapp-chat-routes.resolver';
import type { WhatsappChatRouteRow } from '../../domain/whatsapp-chat-route.policy';
import { ReadWhatsappChatRoutesQuery } from './read-whatsapp-chat-routes.query';

/** Those of the named chats a number lists, in the list's order, each with who answers it. */
@QueryHandler(ReadWhatsappChatRoutesQuery)
export class ReadWhatsappChatRoutesQueryHandler
  implements IQueryHandler<ReadWhatsappChatRoutesQuery, WhatsappChatRouteRow[]>
{
  constructor(private readonly routes: WhatsappChatRoutesResolver) {}

  async execute({
    scope,
    accountId,
    chatIds,
  }: ReadWhatsappChatRoutesQuery): Promise<WhatsappChatRouteRow[]> {
    return (await this.routes.byIds(scope, accountId, chatIds)).rows;
  }
}
