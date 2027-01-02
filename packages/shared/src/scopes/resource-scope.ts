import type { OrganizationId } from '../schemas/ids.js';

/**
 * Resource scoping narrows a credential to specific organizations, on top of
 * the permissions it carries. `null` means "every organization the owner
 * belongs to" — the credential inherits the owner's reach and follows them as
 * they join or leave organizations, rather than pinning a list at mint time.
 */
export interface ResourceScope {
  organizationIds: OrganizationId[] | null;
}

export const UNRESTRICTED_RESOURCE_SCOPE: ResourceScope = {
  organizationIds: null,
};

/**
 * May this credential act on `organizationId`?
 *
 * A request that carries no organization at all is allowed: routes that are not
 * organization-bound (the user directory, role definitions) are governed by
 * scopes alone. A route that names a row and not its organization looks the
 * organization up and asks again with it (`CredentialReachPolicy` in the API).
 */
export function isOrganizationAllowed(
  scope: ResourceScope | null | undefined,
  organizationId: OrganizationId | null | undefined,
): boolean {
  const allowed = scope?.organizationIds;
  if (!allowed) return true;
  if (!organizationId) return true;
  return allowed.includes(organizationId);
}

/** An empty or absent organization list is unrestricted. */
export function toResourceScope(
  organizationIds: readonly OrganizationId[] | null | undefined,
): ResourceScope {
  if (!organizationIds || organizationIds.length === 0) return UNRESTRICTED_RESOURCE_SCOPE;
  return { organizationIds: [...new Set(organizationIds)].sort() };
}
