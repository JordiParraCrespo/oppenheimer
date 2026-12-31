import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class FindRoleByIdQuery extends QueryBase {
  readonly roleId: string;
  readonly organizationId?: OrganizationId | null;

  constructor(roleId: string, organizationId?: OrganizationId | null) {
    super();
    this.roleId = roleId;
    this.organizationId = organizationId;
  }
}
