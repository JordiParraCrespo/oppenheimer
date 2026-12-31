import { Injectable } from '@nestjs/common';
import { OutboxService } from '@oppenheimer/backend-ddd';
import type { PullRequestTouchesPort } from '../application/pull-requests/pull-request-touches.port';
import type { PullRequestTouchedDomainEvent } from '../domain/events/pull-request-touched.domain-event';

/** Stages the event on the outbox, which delivers it again when a listener fails. */
@Injectable()
export class OutboxPullRequestTouchesAdapter implements PullRequestTouchesPort {
  constructor(private readonly outbox: OutboxService) {}

  async announce(event: PullRequestTouchedDomainEvent): Promise<void> {
    await this.outbox.transaction((manager) => this.outbox.stageEvents(manager, [event]));
  }
}
