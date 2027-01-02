import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import { MailGmailNotConnectedError } from '../../application/mail-errors.factory';
import type { GmailConnectionRepositoryPort } from '../../database/gmail-connection.repository.port';
import { GMAIL_CONNECTION_REPOSITORY } from '../../mail.di-tokens';
import { FindGmailConnectionQuery, type GmailConnectionView } from './find-gmail-connection.query';

/** One of the caller's own Gmail accounts; someone else's, or none, is `MAIL_001`. */
@QueryHandler(FindGmailConnectionQuery)
export class FindGmailConnectionQueryHandler
  implements IQueryHandler<FindGmailConnectionQuery, GmailConnectionView>
{
  constructor(
    @Inject(GMAIL_CONNECTION_REPOSITORY)
    private readonly connections: GmailConnectionRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, id }: FindGmailConnectionQuery): Promise<GmailConnectionView> {
    const found = await this.connections.findOwnById(scope, id);
    const connection = requireFound(found, MailGmailNotConnectedError);
    return { connection, readAt: this.clock.now().toDate() };
  }
}
