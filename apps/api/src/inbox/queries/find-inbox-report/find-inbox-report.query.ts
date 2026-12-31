import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class FindInboxReportQuery extends QueryBase {
  constructor(
    /** The request's workspace; null when it acts in none. */
    readonly organizationId: OrganizationId | null,
    readonly reportId: string,
  ) {
    super();
  }
}
