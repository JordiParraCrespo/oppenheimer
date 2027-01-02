import type { OrganizationId } from '@oppenheimer/shared';

/**
 * Deletes the row of an organization whose delete Better Auth has allowed.
 *
 * Better Auth's hook is the kernel's, but the row is the organizations
 * module's, and so is the event its delete owes. The kernel asks through this
 * port so it names no feature module; `organizations` binds its repository to
 * {@link ORGANIZATION_ERASURE}.
 */
export interface OrganizationErasurePort {
  /**
   * The organization and everything that goes with it, in the transaction that
   * stages its event: false, with nothing deleted, when sessions still keep it.
   */
  eraseUnlessHeld(organizationId: OrganizationId): Promise<boolean>;
}
