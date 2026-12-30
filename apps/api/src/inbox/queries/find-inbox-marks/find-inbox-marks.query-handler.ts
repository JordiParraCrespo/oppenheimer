import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import { INBOX_MARKS_MAX } from '@oppenheimer/shared';
import type { InboxMarkRepositoryPort } from '../../database/inbox-mark.repository.port';
import type { InboxMarkEntity } from '../../domain/inbox-mark.entity';
import { INBOX_MARK_REPOSITORY } from '../../inbox.di-tokens';
import { FindInboxMarksQuery } from './find-inbox-marks.query';

/**
 * The caller's marks in the workspace that still hold: a snooze whose end
 * has passed is left out, so its item is back.
 */
@QueryHandler(FindInboxMarksQuery)
export class FindInboxMarksQueryHandler
  implements IQueryHandler<FindInboxMarksQuery, InboxMarkEntity[]>
{
  constructor(
    @Inject(INBOX_MARK_REPOSITORY) private readonly marks: InboxMarkRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({ organizationId, userId }: FindInboxMarksQuery): Promise<InboxMarkEntity[]> {
    requireOrganization(organizationId);
    return this.marks.findInForce(
      organizationId,
      userId,
      this.clock.now().toDate(),
      INBOX_MARKS_MAX,
    );
  }
}
