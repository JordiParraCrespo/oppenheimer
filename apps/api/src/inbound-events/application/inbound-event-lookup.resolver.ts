import { Inject, Injectable } from '@nestjs/common';
import type { OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { InboundEventRepositoryPort } from '../database/inbound-event.repository.port';
import type { StoredExternalEvent } from '../domain/external-event.types';
import { INBOUND_EVENT_REPOSITORY } from '../inbound-events.di-tokens';
import type {
  InboundEventLookupPort,
  MatchingEvents,
  MatchingEventsQuery,
} from './inbound-event-lookup.port';

@Injectable()
export class InboundEventLookupResolver implements InboundEventLookupPort {
  constructor(
    @Inject(INBOUND_EVENT_REPOSITORY)
    private readonly store: InboundEventRepositoryPort,
  ) {}

  findOne(organizationId: OrganizationId, id: string): Promise<Option<StoredExternalEvent>> {
    return this.store.findOne(organizationId, id);
  }

  findMatching(query: MatchingEventsQuery): Promise<MatchingEvents> {
    return this.store.findMatching(query);
  }
}
