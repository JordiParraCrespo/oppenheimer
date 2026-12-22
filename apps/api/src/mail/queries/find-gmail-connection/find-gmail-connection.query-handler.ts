import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import { MailGmailNotConnectedError } from '../../application/mail-errors.factory';
import type { GmailConnectionRepositoryPort } from '../../database/gmail-connection.repository.port';
import type { GmailConnectionEntity } from '../../domain/gmail-connection.entity';
import { GMAIL_CONNECTION_REPOSITORY } from '../../mail.di-tokens';
import { FindGmailConnectionQuery } from './find-gmail-connection.query';

/** One of the caller's own Gmail accounts; someone else's, or none, is `MAIL_001`. */
@QueryHandler(FindGmailConnectionQuery)
export class FindGmailConnectionQueryHandler
  implements IQueryHandler<FindGmailConnectionQuery, GmailConnectionEntity>
{
  constructor(
    @Inject(GMAIL_CONNECTION_REPOSITORY)
    private readonly connections: GmailConnectionRepositoryPort,
  ) {}

  async execute({ scope, id }: FindGmailConnectionQuery): Promise<GmailConnectionEntity> {
    const found = await this.connections.findOwnById(scope, id);
    return requireFound(found, MailGmailNotConnectedError);
  }
}
