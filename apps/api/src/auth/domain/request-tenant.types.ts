import type { OrganizationId } from '@oppenheimer/shared';

/**
 * The one organization a request acts in — its **tenant**. Written once, when
 * the request is authenticated, and read by everything that asks which
 * organization: the ability, the `${activeOrganizationId}` placeholder, the
 * access scope and the handlers.
 */
export interface RequestTenant {
  /** `null` when the request acts in no organization: only global roles count. */
  readonly organizationId: OrganizationId | null;
}

export interface TenantRequest {
  tenant?: RequestTenant;
}

/** A request nothing stamped acts in no organization. */
export function tenantOrganizationIdOf(request: TenantRequest): OrganizationId | null {
  return request.tenant?.organizationId ?? null;
}
