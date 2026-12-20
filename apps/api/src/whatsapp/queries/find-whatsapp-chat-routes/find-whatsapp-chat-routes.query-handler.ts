import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { WhatsappChatRoutesResolver } from '../../application/whatsapp-chat-routes.resolver';
import type { WhatsappChatRoutePage } from '../../domain/whatsapp-chat-route.policy';
import { FindWhatsappChatRoutesQuery } from './find-whatsapp-chat-routes.query';

/**
 * One page of the chats Settings lists for one of the caller's numbers, merged,
 * narrowed, counted and cut in the database, with who answers each and how
 * each allowed one stands.
 */
@QueryHandler(FindWhatsappChatRoutesQuery)
export class FindWhatsappChatRoutesQueryHandler
  implements IQueryHandler<FindWhatsappChatRoutesQuery, WhatsappChatRoutePage>
{
  constructor(private readonly routes: WhatsappChatRoutesResolver) {}

  execute({
    scope,
    accountId,
    request,
  }: FindWhatsappChatRoutesQuery): Promise<WhatsappChatRoutePage> {
    return this.routes.page(scope, accountId, request);
  }
}
