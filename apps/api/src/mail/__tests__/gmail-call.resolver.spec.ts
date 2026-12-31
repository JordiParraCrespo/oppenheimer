import { FakeClock, Time } from '@oppenheimer/backend-core';
import { GmailCallResolver } from '../application/gmail-call.resolver';
import { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import {
  gmailConnectionRepositoryFake,
  gmailProviderFake,
  tokenSealerFake,
} from './mail-ports.spec-support';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

const CONNECTION = GmailConnectionEntity.connect({
  organizationId: 'org-1',
  userId: 'owner-1',
  googleSubject: 'sub-1',
  accountEmail: 'ana@gmail.test',
  label: 'Personal',
  refreshTokenSealed: Buffer.from('sealed'),
  scopes: [],
});

describe('GmailCallResolver', () => {
  // What breaks this: the cause dropped, so the log never says whether Gmail stalled or hung up.
  it('keeps what kept Gmail from answering as the cause of its unavailable error', async () => {
    const calls = new GmailCallResolver(
      gmailProviderFake(),
      tokenSealerFake({ open: () => 'refresh' }),
      gmailConnectionRepositoryFake(),
      clock,
    );
    const lost = new TypeError('terminated');
    await expect(calls.call(CONNECTION, () => Promise.reject(lost))).rejects.toMatchObject({
      code: 'MAIL_007',
      cause: lost,
    });
  });
});
