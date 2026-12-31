import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

export class GetMembershipQuery extends QueryBase {
  readonly organizationId: OrganizationId;
  readonly userId: UserId;

  constructor(props: { organizationId: OrganizationId; userId: UserId }) {
    super();
    this.organizationId = props.organizationId;
    this.userId = props.userId;
  }
}
