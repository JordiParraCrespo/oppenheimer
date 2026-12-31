import { Logger } from '@nestjs/common';
import { testId } from '../../../__tests__/ids.spec-support';
import { UserDeletedDomainEvent } from '../../domain/events/user-deleted.domain-event';
import { UserDeletedDomainEventHandler } from '../event-handlers/user-deleted.domain-event-handler';

/**
 * What a deleted account leaves in the log: its id, once. What breaks this:
 * the address the event carries, which would outlive the erased account.
 */
describe('UserDeletedDomainEventHandler', () => {
  it('logs the deletion once by the account’s id, never its address', () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    new UserDeletedDomainEventHandler().handle(
      new UserDeletedDomainEvent({ aggregateId: testId('user-1'), email: 'ana@example.com' }),
    );

    expect(log.mock.calls).toStrictEqual([[{ message: 'User deleted', userId: 'user-1' }]]);
    log.mockRestore();
  });
});
