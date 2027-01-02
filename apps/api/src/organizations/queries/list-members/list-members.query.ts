import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class ListMembersQuery extends QueryBase {
  readonly organizationId: OrganizationId;
  readonly search: string | undefined;
  readonly roleIds: string[] | undefined;

  constructor(props: {
    organizationId: OrganizationId;
    search: string | undefined;
    roleIds: string[] | undefined;
  }) {
    super();
    this.organizationId = props.organizationId;
    this.search = props.search;
    this.roleIds = props.roleIds;
  }
}
