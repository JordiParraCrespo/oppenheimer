import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../__tests__/ids.spec-support';
import { mailSendRepositoryFake } from '../../../__tests__/mail-ports.spec-support';
import { CancelScheduledMailCommand } from '../cancel-scheduled-mail.command';
import { CancelScheduledMailCommandHandler } from '../cancel-scheduled-mail.command-handler';

/**
 * Cancelling a scheduled send: one that
 * still waits is stopped; one that no longer waits is `MAIL_017`. The race
 * between a cancel and the minute job's claim is the integration suite's.
 */
describe('CancelScheduledMailCommandHandler', () => {
  it('refuses with MAIL_017 a send that no longer waits', async () => {
    const sends = mailSendRepositoryFake({ cancelOwn: async () => false });
    const handler = new CancelScheduledMailCommandHandler(sends);

    await expect(
      handler.execute(
        new CancelScheduledMailCommand({
          scope: emptyScope(testId('owner-1'), testId('org-1')),
          sendId: 'send-1',
        }),
      ),
    ).rejects.toMatchObject({ code: 'MAIL_017' });

    sends.cancelOwn.mockResolvedValueOnce(true);
    await expect(
      handler.execute(
        new CancelScheduledMailCommand({
          scope: emptyScope(testId('owner-1'), testId('org-1')),
          sendId: 'send-1',
        }),
      ),
    ).resolves.toBe('send-1');
  });
});
