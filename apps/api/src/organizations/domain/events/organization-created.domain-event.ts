import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId, UserId } from '@oppenheimer/shared';

/**
 * Someone created an organization from the console (`POST /organizations`),
 * as opposed to the personal workspace sign-up provisions, which raises
 * `PersonalWorkspaceProvisionedDomainEvent`.
 *
 * Staged on the outbox after Better Auth has committed the organization, in a
 * transaction of ours, so a listener that fails is tried again. A process that
 * dies between the two commits never stages it: what a listener would have
 * provisioned is provisioned on first use.
 */
export class OrganizationCreatedDomainEvent extends DomainEvent<OrganizationId> {
  /** The account that created it, and its first owner. */
  readonly creatorId: UserId;

  constructor(props: DomainEventProps<OrganizationCreatedDomainEvent>) {
    super(props);
    this.creatorId = props.creatorId;
  }
}
