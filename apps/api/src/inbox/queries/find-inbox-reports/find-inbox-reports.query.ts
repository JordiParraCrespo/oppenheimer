import { QueryBase } from '@oppenheimer/backend-ddd';
import type { InboxReportStatus, OrganizationId } from '@oppenheimer/shared';

export class FindInboxReportsQuery extends QueryBase {
  constructor(
    /** The request's workspace; null when it acts in none. */
    readonly organizationId: OrganizationId | null,
    readonly status: InboxReportStatus,
    readonly limit: number,
    /** The previous page's `meta.nextCursor`, as the client sent it. */
    readonly cursor?: string,
  ) {
    super();
  }
}
