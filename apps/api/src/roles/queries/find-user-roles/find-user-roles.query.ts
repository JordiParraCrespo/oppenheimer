import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

export class FindUserRolesQuery extends QueryBase {
  readonly userId: UserId;
  readonly organizationId?: OrganizationId | null;

  constructor(userId: UserId, organizationId?: OrganizationId | null) {
    super();
    this.userId = userId;
    this.organizationId = organizationId;
  }
}
