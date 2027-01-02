import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

/**
 * The answer depends on the caller's live roles and active organization, so
 * only the server can compute it.
 */
export class GetMyPermissionsQuery extends QueryBase {
  readonly userId: UserId;
  readonly role?: string;
  readonly organizationId?: OrganizationId | null;

  constructor(props: {
    userId: UserId;
    role?: string;
    organizationId?: OrganizationId | null;
  }) {
    super();
    this.userId = props.userId;
    this.role = props.role;
    this.organizationId = props.organizationId;
  }
}
