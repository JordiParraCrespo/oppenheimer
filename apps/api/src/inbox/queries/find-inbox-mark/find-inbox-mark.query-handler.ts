import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { requireFound } from '@oppenheimer/backend-core';
import { InboxMarkNotFoundError } from '../../application/inbox-errors.factory';
import type { InboxMarkRepositoryPort } from '../../database/inbox-mark.repository.port';
import type { InboxMarkEntity } from '../../domain/inbox-mark.entity';
import { INBOX_MARK_REPOSITORY } from '../../inbox.di-tokens';
import { FindInboxMarkQuery } from './find-inbox-mark.query';

/** The caller's mark on one occurrence, read back after a put. */
@QueryHandler(FindInboxMarkQuery)
export class FindInboxMarkQueryHandler
  implements IQueryHandler<FindInboxMarkQuery, InboxMarkEntity>
{
  constructor(@Inject(INBOX_MARK_REPOSITORY) private readonly marks: InboxMarkRepositoryPort) {}

  async execute({ organizationId, userId, itemKey }: FindInboxMarkQuery): Promise<InboxMarkEntity> {
    requireOrganization(organizationId);
    return requireFound(
      await this.marks.findOne(organizationId, userId, itemKey),
      InboxMarkNotFoundError,
      { detail: `No mark on ${itemKey}` },
    );
  }
}
