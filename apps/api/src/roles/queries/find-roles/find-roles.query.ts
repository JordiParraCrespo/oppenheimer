import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class FindRolesQuery extends QueryBase {
  readonly page: number;
  readonly limit: number;
  readonly search?: string;
  readonly organizationId?: OrganizationId | null;

  constructor(props: {
    page: number;
    limit: number;
    search?: string;
    organizationId?: OrganizationId | null;
  }) {
    super();
    this.page = props.page;
    this.limit = props.limit;
    this.search = props.search;
    this.organizationId = props.organizationId;
  }
}
