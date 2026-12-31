import type { OrganizationCreatedDomainEvent } from '../domain/events/organization-created.domain-event';

/**
 * Tells the rest of the API of an organization Better Auth made. Its API
 * commits the row itself, so this comes after it, in a transaction of its own:
 * a listener covers for a process that stopped in between.
 */
export interface OrganizationAnnouncementsPort {
  /** Resolves once the event is kept, so a restart does not lose it. */
  announce(event: OrganizationCreatedDomainEvent): Promise<void>;
}
