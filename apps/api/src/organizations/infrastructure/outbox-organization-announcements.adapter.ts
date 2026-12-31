import { Injectable } from '@nestjs/common';
import { OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationAnnouncementsPort } from '../application/organization-announcements.port';
import type { OrganizationCreatedDomainEvent } from '../domain/events/organization-created.domain-event';

/** Stages the event on the outbox, which delivers it again when a listener fails. */
@Injectable()
export class OutboxOrganizationAnnouncementsAdapter implements OrganizationAnnouncementsPort {
  constructor(private readonly outbox: OutboxService) {}

  async announce(event: OrganizationCreatedDomainEvent): Promise<void> {
    await this.outbox.transaction((manager) => this.outbox.stageEvents(manager, [event]));
  }
}
