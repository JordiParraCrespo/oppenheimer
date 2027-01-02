import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId } from '@oppenheimer/shared';

/**
 * An organization is gone, and with it every membership of it: its owner
 * deleted it, or deleted the account that alone owned it. `aggregateId` is the
 * organization. What its rows did not take with them by a foreign key is owed
 * by whoever listens (the api-tokens module revokes the tokens pinned to it).
 * Delivered at least once, and never undone: listeners are idempotent.
 */
export class OrganizationDeletedDomainEvent extends DomainEvent<OrganizationId> {
  constructor(props: Omit<DomainEventProps<OrganizationDeletedDomainEvent>, 'reason'>) {
    super({
      ...props,
      reason: 'An organization was deleted; the API tokens pinned to it must be revoked',
    });
  }
}
