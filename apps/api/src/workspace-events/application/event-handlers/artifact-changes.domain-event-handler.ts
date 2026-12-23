import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ArtifactChangedDomainEvent } from '../../../artifacts/domain/events/artifact-changed.domain-event';
import { WORKSPACE_EVENT_BUS } from '../../workspace-events.di-tokens';
import type { WorkspaceEventBusPort } from '../workspace-event-bus.port';

/**
 * A page changed in a workspace's Artifacts (a bot published or replaced it,
 * the person shared, unshared or deleted it): tell the workspace's consoles,
 * so an open gallery and an open page show it without a reload.
 */
@Injectable()
export class ArtifactChangesDomainEventHandler {
  constructor(
    @Inject(WORKSPACE_EVENT_BUS)
    private readonly bus: WorkspaceEventBusPort,
  ) {}

  @OnEvent(ArtifactChangedDomainEvent.name, { suppressErrors: false })
  async handle(
    event: Pick<ArtifactChangedDomainEvent, 'organizationId' | 'artifactId'>,
  ): Promise<void> {
    await this.bus.publish(
      { organizationId: event.organizationId },
      { type: 'artifact.changed', id: event.artifactId },
    );
  }
}
