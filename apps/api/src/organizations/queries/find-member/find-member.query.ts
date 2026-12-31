import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class FindMemberQuery extends QueryBase {
  readonly organizationId: OrganizationId;
  readonly memberId: string;

  constructor(props: { organizationId: OrganizationId; memberId: string }) {
    super();
    this.organizationId = props.organizationId;
    this.memberId = props.memberId;
  }
}
