import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';

export class FindOrganizationQuery extends QueryBase {
  readonly organizationId: OrganizationId;

  constructor(props: { organizationId: OrganizationId }) {
    super();
    this.organizationId = props.organizationId;
  }
}
