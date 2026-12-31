import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

export class FindInboxMarkQuery extends QueryBase {
  constructor(
    /** The request's workspace; null when it acts in none. */
    readonly organizationId: OrganizationId | null,
    readonly userId: UserId,
    readonly itemKey: string,
  ) {
    super();
  }
}
