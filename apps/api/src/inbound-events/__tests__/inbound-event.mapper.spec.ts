import { testId } from '../../__tests__/ids.spec-support';
import { InboundEventMapper } from '../database/inbound-event.mapper';
import { InboundEventOrmEntity } from '../database/inbound-event.orm-entity';

/**
 * An event as it is read back. What breaks this: the account that acted left
 * out on the way, so an ask on GitHub is never known to be its owner's.
 */
const AT = new Date('2026-12-01T10:00:00Z');
const stored = (actorId: string | null) =>
  Object.assign(new InboundEventOrmEntity(), {
    id: 'event-1',
    organizationId: testId('org-1'),
    source: 'github',
    eventType: 'mention',
    externalId: 'delivery-1:mention',
    subjectRef: '42',
    actorLogin: 'octocat',
    actorIsOwnApp: false,
    actorId,
    attributes: {},
    context: { subjectName: 'acme/app' },
    occurredAt: AT,
    receivedAt: AT,
    schemaVersion: 1,
  });

describe('InboundEventMapper.eventToDomain', () => {
  it.each(['583231', null])('reads back who acted, by login and account id (%s)', (actorId) => {
    expect(new InboundEventMapper().eventToDomain(stored(actorId)).actor).toEqual({
      login: 'octocat',
      isOwnApp: false,
      id: actorId,
    });
  });
});
