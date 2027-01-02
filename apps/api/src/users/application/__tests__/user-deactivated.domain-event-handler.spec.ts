import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { accountSessionsFake } from '../../__tests__/users-ports.spec-support';
import { UserDeactivatedDomainEvent } from '../../domain/events/user-deactivated.domain-event';
import { UserDeactivatedDomainEventHandler } from '../event-handlers/user-deactivated.domain-event-handler';

/** The event as the outbox relay delivers it: its payload, a plain object, not the class. */
const delivered = (): UserDeactivatedDomainEvent => ({
  ...new UserDeactivatedDomainEvent({
    aggregateId: testId('user-uuid'),
    reason: 'Account deactivated',
  }),
});

describe('UserDeactivatedDomainEventHandler', () => {
  it("revokes the deactivated account's sessions once", async () => {
    const sessions = accountSessionsFake({ revokeAll: async () => undefined });
    const handler = new UserDeactivatedDomainEventHandler(sessions);

    await handler.handle(delivered());

    expect(sessions.revokeAll).toHaveBeenCalledExactlyOnceWith('user-uuid');
  });

  it('fails when the revocation fails, so the relay retries it', async () => {
    const sessions = accountSessionsFake({
      revokeAll: async () => {
        throw new Error('database unavailable');
      },
    });
    const handler = new UserDeactivatedDomainEventHandler(sessions);

    await expect(handler.handle(delivered())).rejects.toThrow('database unavailable');
  });
});
