import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

/**
 * Asks for the permission catalog and the subset of it the caller may grant.
 *
 * The grantable half depends on the caller's live roles, so only the server can
 * compute it — the role builder disables what it gets back rather than letting
 * an admin compose a role the API will reject.
 */
export class FindAuthzCatalogQuery extends QueryBase {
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
