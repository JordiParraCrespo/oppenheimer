import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

/**
 * Asks which permissions a given principal may put on a credential. The answer
 * depends on their live roles, so only the server can compute it — this is what
 * the token-creation screen reads.
 */
export class FindGrantablePermissionsQuery extends QueryBase {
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
