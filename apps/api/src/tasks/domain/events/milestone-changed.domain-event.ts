import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId } from '@oppenheimer/shared';
import type { PlanWriteKind } from '../plan-change.types';

/** A milestone's row was written; like `TaskChangedDomainEvent`, it carries its workspace. */
export class MilestoneChangedDomainEvent extends DomainEvent {
  readonly organizationId: OrganizationId;
  readonly change: PlanWriteKind;

  constructor(props: DomainEventProps<MilestoneChangedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.change = props.change;
  }
}
