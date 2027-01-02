import { SLACK_DELIVERY_EVENT } from '../infrastructure/slack-event-normalizer.util';
import { SlackEventSource } from '../infrastructure/slack-event-source.adapter';

/**
 * Slack as a source of the inbound-events hub: which workspace its delivery goes
 * to. What breaks this: a delivery that resolves to no workspace, so no routine
 * hears of it. What a payload without an id answers is `delivery-tenant.policy.spec.ts`.
 */
describe('SlackEventSource', () => {
  it('stores a delivery in the workspace its payload names', async () => {
    const tenants = await new SlackEventSource().resolveTenants({
      id: 'delivery-1',
      source: 'slack',
      deliveryId: 'delivery-1',
      eventName: SLACK_DELIVERY_EVENT,
      payload: { organizationId: 'org-1' },
      receivedAt: new Date('2026-10-29T12:05:00Z'),
    });

    expect(tenants).toEqual(['org-1']);
  });
});
