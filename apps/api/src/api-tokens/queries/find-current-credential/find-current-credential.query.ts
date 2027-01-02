import { QueryBase } from '@oppenheimer/backend-ddd';
import type { OrganizationId, Scope, UserId } from '@oppenheimer/shared';

/**
 * `grantedScopes` is what the credential carries; `effectiveScopes` is that
 * intersected with the owner's live roles.
 */
export class FindCurrentCredentialQuery extends QueryBase {
  readonly userId: UserId;
  readonly role?: string;
  readonly organizationId?: OrganizationId | null;
  /** `null` for a browser session, which carries no scope restriction. */
  readonly grantedScopes: Scope[] | null;

  constructor(props: {
    userId: UserId;
    role?: string;
    organizationId?: OrganizationId | null;
    grantedScopes: Scope[] | null;
  }) {
    super();
    this.userId = props.userId;
    this.role = props.role;
    this.organizationId = props.organizationId;
    this.grantedScopes = props.grantedScopes;
  }
}
