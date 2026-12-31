import { GMAIL_DELIVERY_EVENT } from '../infrastructure/gmail-event-normalizer.util';
import { GmailEventSource } from '../infrastructure/gmail-event-source.adapter';

/**
 * Gmail as a source of the inbound-events hub: which workspace its delivery goes
 * to. What breaks this: a delivery that resolves to no workspace, so no routine
 * hears of it. What a payload without an id answers is `delivery-tenant.policy.spec.ts`.
 */
describe('GmailEventSource', () => {
  it('stores a delivery in the workspace its payload names', async () => {
    const tenants = await new GmailEventSource().resolveTenants({
      id: 'delivery-1',
      source: 'gmail',
      deliveryId: 'delivery-1',
      eventName: GMAIL_DELIVERY_EVENT,
      payload: { organizationId: 'org-1' },
      receivedAt: new Date('2026-10-29T12:05:00Z'),
    });

    expect(tenants).toEqual(['org-1']);
  });
});
