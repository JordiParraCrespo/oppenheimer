import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import type { KeysetPage } from '@oppenheimer/backend-ddd';
import type { InboxReportRepositoryPort } from '../../database/inbox-report.repository.port';
import type { InboxReportEntity } from '../../domain/inbox-report.entity';
import { decodeInboxReportCursor } from '../../domain/inbox-report-cursor.policy';
import { INBOX_REPORT_REPOSITORY } from '../../inbox.di-tokens';
import { FindInboxReportsQuery } from './find-inbox-reports.query';

/**
 * One page of the workspace's reports in one status, the newest first,
 * walked by key from the cursor: a report answered or posted between two
 * pages is neither skipped nor read twice.
 */
@QueryHandler(FindInboxReportsQuery)
export class FindInboxReportsQueryHandler
  implements IQueryHandler<FindInboxReportsQuery, KeysetPage<InboxReportEntity>>
{
  constructor(
    @Inject(INBOX_REPORT_REPOSITORY) private readonly reports: InboxReportRepositoryPort,
  ) {}

  async execute({
    organizationId,
    status,
    limit,
    cursor,
  }: FindInboxReportsQuery): Promise<KeysetPage<InboxReportEntity>> {
    requireOrganization(organizationId);
    const after = cursor ? decodeInboxReportCursor(cursor, status) : undefined;
    return this.reports.findPage(organizationId, status, limit, after);
  }
}
