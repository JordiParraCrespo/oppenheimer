import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { ACCOUNT_SESSION_REPOSITORY, ADMIN_AUTH } from '../../admin.di-tokens';
import { accountSessionCursor } from '../../application/account-session-cursor.policy';
import type {
  AccountSession,
  AccountSessionRepositoryPort,
} from '../../database/account-session.repository.port';
import type { AdminAuthPort } from '../../infrastructure/admin-auth.port';
import { ListUserSessionsPageQuery } from './list-user-sessions-page.query';

/** One page of an account’s live sign-in sessions, never their tokens. */
@QueryHandler(ListUserSessionsPageQuery)
export class ListUserSessionsPageQueryHandler
  implements IQueryHandler<ListUserSessionsPageQuery, ListPage<AccountSession>>
{
  constructor(
    @Inject(ADMIN_AUTH) private readonly admin: AdminAuthPort,
    @Inject(ACCOUNT_SESSION_REPOSITORY) private readonly sessions: AccountSessionRepositoryPort,
  ) {}

  async execute({
    headers,
    userId,
    page,
  }: ListUserSessionsPageQuery): Promise<ListPage<AccountSession>> {
    const request = listPageRequestOf(page, accountSessionCursor);
    await this.admin.assertMayListSessions(headers);
    return this.sessions.findLivePage(userId, request);
  }
}
