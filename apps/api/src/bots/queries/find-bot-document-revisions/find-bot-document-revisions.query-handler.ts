import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { BOT_DOCUMENT_REPOSITORY } from '../../bots.di-tokens';
import type { BotDocumentRepositoryPort } from '../../database/bot-document.repository.port';
import { decodeBotRevisionCursor } from '../../domain/documents/bot-revision-cursor.policy';
import {
  FindBotDocumentRevisionsQuery,
  type FindBotDocumentRevisionsResult,
} from './find-bot-document-revisions.query';

/**
 * One page of a document's history, newest first, walked by revision number
 * from the cursor: what the revisions list draws and a revert picks from.
 */
@QueryHandler(FindBotDocumentRevisionsQuery)
export class FindBotDocumentRevisionsQueryHandler
  implements IQueryHandler<FindBotDocumentRevisionsQuery, FindBotDocumentRevisionsResult>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    @Inject(BOT_DOCUMENT_REPOSITORY)
    private readonly documents: BotDocumentRepositoryPort,
  ) {}

  async execute(query: FindBotDocumentRevisionsQuery): Promise<FindBotDocumentRevisionsResult> {
    const name = this.lookup.documentName(query.name);
    const before = query.cursor ? decodeBotRevisionCursor(query.cursor, name) : undefined;
    await this.lookup.bot(query.scope, query.botId);
    const page = await this.documents.findRevisions(
      query.scope,
      query.botId,
      name,
      query.limit,
      before,
    );
    return { name, page };
  }
}
