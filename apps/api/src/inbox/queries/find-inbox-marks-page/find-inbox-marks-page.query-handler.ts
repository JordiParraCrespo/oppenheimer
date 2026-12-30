import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { inboxMarkCursor } from '../../application/inbox-mark-cursor.policy';
import type { InboxMarkRepositoryPort } from '../../database/inbox-mark.repository.port';
import type { InboxMarkEntity } from '../../domain/inbox-mark.entity';
import { INBOX_MARK_REPOSITORY } from '../../inbox.di-tokens';
import { FindInboxMarksPageQuery } from './find-inbox-marks-page.query';

/** One page of the caller’s marks in the workspace that still hold. */
@QueryHandler(FindInboxMarksPageQuery)
export class FindInboxMarksPageQueryHandler
  implements IQueryHandler<FindInboxMarksPageQuery, ListPage<InboxMarkEntity>>
{
  constructor(
    @Inject(INBOX_MARK_REPOSITORY) private readonly marks: InboxMarkRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({
    organizationId,
    userId,
    page,
  }: FindInboxMarksPageQuery): Promise<ListPage<InboxMarkEntity>> {
    requireOrganization(organizationId);
    return this.marks.findInForcePage(
      organizationId,
      userId,
      this.clock.now().toDate(),
      listPageRequestOf(page, inboxMarkCursor),
    );
  }
}
