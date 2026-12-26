import { DomainEvent, type DomainEventProps } from '@oppenheimer/backend-ddd/domain';

/**
 * Raised when a page is published, replaced, shared, unshared or deleted.
 * The workspace's consoles re-read their Artifacts (`artifact.changed`).
 */
export class ArtifactChangedDomainEvent extends DomainEvent {
  readonly organizationId: string;
  readonly artifactId: string;

  constructor(props: DomainEventProps<ArtifactChangedDomainEvent>) {
    super(props);
    this.organizationId = props.organizationId;
    this.artifactId = props.artifactId;
  }
}
