import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { GmailConnectionRepositoryPort } from '../../database/gmail-connection.repository.port';
import { GMAIL_CONNECTION_REPOSITORY } from '../../mail.di-tokens';
import type { GmailConnectionView } from '../find-gmail-connection/find-gmail-connection.query';
import { FindGmailAccountsQuery } from './find-gmail-accounts.query';

/** Oldest first, all as of one instant; none is an empty list, not an error. */
@QueryHandler(FindGmailAccountsQuery)
export class FindGmailAccountsQueryHandler
  implements IQueryHandler<FindGmailAccountsQuery, GmailConnectionView[]>
{
  constructor(
    @Inject(GMAIL_CONNECTION_REPOSITORY)
    private readonly connections: GmailConnectionRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({ scope }: FindGmailAccountsQuery): Promise<GmailConnectionView[]> {
    const connections = await this.connections.findAllOwn(scope);
    const readAt = this.clock.now().toDate();
    return connections.map((connection) => ({ connection, readAt }));
  }
}
