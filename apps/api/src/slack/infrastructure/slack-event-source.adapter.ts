import { Injectable } from '@nestjs/common';
import type { OrganizationId } from '@oppenheimer/shared';
import type { ExternalEventSourcePort } from '../../inbound-events/application/external-event-source.port';
import { tenantNamedIn } from '../../inbound-events/domain/delivery-tenant.policy';
import type {
  ExternalEvent,
  InboundDelivery,
} from '../../inbound-events/domain/external-event.types';
import { normalizeSlackDelivery, SLACK_DELIVERY_EVENT } from './slack-event-normalizer.util';

/**
 * Slack, as a source of the inbound-events hub: a new message in a channel a
 * routine watches. The events endpoint has checked the request's signature
 * against the app's secret and named the app, so the workspace is the one
 * that app belongs to, and nothing here is verified again.
 */
@Injectable()
export class SlackEventSource implements ExternalEventSourcePort {
  readonly id = 'slack' as const;

  accepts(eventName: string): boolean {
    return eventName === SLACK_DELIVERY_EVENT;
  }

  async resolveTenants(delivery: InboundDelivery): Promise<OrganizationId[]> {
    return tenantNamedIn(delivery);
  }

  normalize(delivery: InboundDelivery): ExternalEvent[] {
    return normalizeSlackDelivery(delivery);
  }
}
