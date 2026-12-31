import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import type { InboxMarkRepositoryPort } from '../../database/inbox-mark.repository.port';
import type { InboxMarkEntity } from '../../domain/inbox-mark.entity';
import { INBOX_MARK_REPOSITORY } from '../../inbox.di-tokens';
import { LookupInboxMarksQuery } from './lookup-inbox-marks.query';

/**
 * The caller's marks on the occurrences named, those that still hold: a
 * snooze whose end has passed is left out, so its item is back. Read by key,
 * so a mark holds however many the caller has changed since.
 */
@QueryHandler(LookupInboxMarksQuery)
export class LookupInboxMarksQueryHandler
  implements IQueryHandler<LookupInboxMarksQuery, InboxMarkEntity[]>
{
  constructor(
    @Inject(INBOX_MARK_REPOSITORY) private readonly marks: InboxMarkRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({
    organizationId,
    userId,
    itemKeys,
  }: LookupInboxMarksQuery): Promise<InboxMarkEntity[]> {
    requireOrganization(organizationId);
    return this.marks.findByKeys(organizationId, userId, itemKeys, this.clock.now().toDate());
  }
}
