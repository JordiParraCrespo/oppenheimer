import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { profileSessionCursor } from '../../application/profile-session-cursor.policy';
import type { OwnedSession, SessionReaderPort } from '../../database/session.repository.port';
import { SESSION_READER } from '../../profile.di-tokens';
import { FindSessionsPageQuery } from './find-sessions-page.query';

/** One page of the devices signed in to the caller’s account. */
@QueryHandler(FindSessionsPageQuery)
export class FindSessionsPageQueryHandler
  implements IQueryHandler<FindSessionsPageQuery, ListPage<OwnedSession>>
{
  constructor(@Inject(SESSION_READER) private readonly sessions: SessionReaderPort) {}

  async execute({ userId, page }: FindSessionsPageQuery): Promise<ListPage<OwnedSession>> {
    return this.sessions.findActivePage(userId, listPageRequestOf(page, profileSessionCursor));
  }
}
