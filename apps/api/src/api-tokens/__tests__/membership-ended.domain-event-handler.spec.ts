/**
 * A membership ending revokes the tokens pinned to that organization. The
 * revocation must reach the outbox relay when it fails, so the delivery is
 * retried: swallowed, the event is marked delivered with the tokens live,
 * and re-adding the person makes them work again. Which rows are revoked is
 * `api-tokens.integration.spec.ts`.
 */
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { MembershipEndedDomainEvent } from '../../organizations/domain/events/membership-ended.domain-event';
import { MembershipEndedDomainEventHandler } from '../application/event-handlers/membership-ended.domain-event-handler';
import { apiTokenRepositoryFake } from './api-tokens-ports.spec-support';

/** Where `@OnEvent` records its listeners; `@nestjs/event-emitter` does not export the key. */
const EVENT_LISTENER_METADATA = 'EVENT_LISTENER_METADATA';

describe('MembershipEndedDomainEventHandler', () => {
  it('lets a failed revocation reach the outbox relay, which retries the delivery', () => {
    const listeners = Reflect.getMetadata(
      EVENT_LISTENER_METADATA,
      MembershipEndedDomainEventHandler.prototype.handle,
    );

    expect(listeners).toEqual([
      { event: MembershipEndedDomainEvent.name, options: { suppressErrors: false } },
    ]);
  });

  it('revokes at the instant of the delivery, for the person and organization of the event', async () => {
    const now = Time.fromDate(new Date('2026-03-03T10:00:00Z'));
    const apiTokens = apiTokenRepositoryFake({ revokePinnedTo: async () => [] });

    await new MembershipEndedDomainEventHandler(apiTokens, new FakeClock(now)).handle({
      aggregateId: testId('org-1'),
      userId: testId('user-1'),
    });

    expect(apiTokens.revokePinnedTo).toHaveBeenCalledWith('user-1', 'org-1', now.toDate());
  });
});
