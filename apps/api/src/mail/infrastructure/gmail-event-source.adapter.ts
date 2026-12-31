import { Injectable } from '@nestjs/common';
import type { OrganizationId } from '@oppenheimer/shared';
import type { ExternalEventSourcePort } from '../../inbound-events/application/external-event-source.port';
import { tenantNamedIn } from '../../inbound-events/domain/delivery-tenant.policy';
import type {
  ExternalEvent,
  InboundDelivery,
} from '../../inbound-events/domain/external-event.types';
import {
  GMAIL_DELIVERY_EVENT,
  GMAIL_TRACK_DELIVERY_EVENT,
  normalizeGmailDelivery,
  normalizeGmailTrackDelivery,
} from './gmail-event-normalizer.util';

/**
 * Gmail, as a source of the inbound-events hub. Its
 * deliveries come from our own poll of the accounts a routine watches, not a
 * webhook, so there is nothing to verify: the poll names the workspace the
 * account belongs to, and this says what its mail means in the catalog's words.
 */
@Injectable()
export class GmailEventSource implements ExternalEventSourcePort {
  readonly id = 'gmail' as const;

  accepts(eventName: string): boolean {
    return eventName === GMAIL_DELIVERY_EVENT || eventName === GMAIL_TRACK_DELIVERY_EVENT;
  }

  async resolveTenants(delivery: InboundDelivery): Promise<OrganizationId[]> {
    return tenantNamedIn(delivery);
  }

  normalize(delivery: InboundDelivery): ExternalEvent[] {
    return delivery.eventName === GMAIL_TRACK_DELIVERY_EVENT
      ? normalizeGmailTrackDelivery(delivery)
      : normalizeGmailDelivery(delivery);
  }
}
