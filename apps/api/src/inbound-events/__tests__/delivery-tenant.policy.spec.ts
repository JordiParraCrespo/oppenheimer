import { tenantNamedIn } from '../domain/delivery-tenant.policy';
import type { InboundDelivery } from '../domain/external-event.types';

/**
 * The workspace a delivery of our own making is stored in. What breaks this: a
 * delivery that names none reaching the hub as one for the workspace `''`, or
 * one we stored being dropped because its id is not a uuid.
 */
const delivery = (payload: Record<string, unknown>): InboundDelivery => ({
  id: 'delivery-1',
  source: 'slack',
  deliveryId: 'app-1:event-1',
  eventName: 'message',
  payload,
  receivedAt: new Date('2026-10-29T12:05:00Z'),
});

describe('tenantNamedIn', () => {
  it.each([
    ['the id its payload was stored with', '0b3e2a1c-1111-4c5d-8e6f-70819203b4c5'],
    ['a stored text that is not a uuid, as it stands', 'org-1'],
  ])('names %s', (_case, organizationId) => {
    expect(tenantNamedIn(delivery({ organizationId }))).toEqual([organizationId]);
  });

  it.each([
    ['an empty id', { organizationId: '' }],
    ['no id', {}],
    ['a number', { organizationId: 7 }],
  ])('names none for %s', (_case, payload) => {
    expect(tenantNamedIn(delivery(payload))).toEqual([]);
  });
});
