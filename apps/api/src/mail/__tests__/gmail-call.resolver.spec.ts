import { ConfigService } from '@nestjs/config';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { testId } from '../../__tests__/ids.spec-support';
import { GmailCallResolver } from '../application/gmail-call.resolver';
import { mailUnconfirmedLog } from '../application/mail-send-log.factory';
import { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import { GmailGateway } from '../infrastructure/gmail.gateway';
import { GmailSendUnconfirmedError } from '../infrastructure/gmail-provider.port';
import {
  gmailConnectionRepositoryFake,
  gmailProviderFake,
  tokenSealerFake,
} from './mail-ports.spec-support';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

const CONNECTION = GmailConnectionEntity.connect({
  organizationId: testId('org-1'),
  userId: testId('owner-1'),
  googleSubject: 'sub-1',
  accountEmail: 'ana@gmail.test',
  label: 'Personal',
  refreshTokenSealed: Buffer.from('sealed'),
  scopes: [],
});

describe('GmailCallResolver', () => {
  afterEach(() => vi.unstubAllGlobals());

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

  // What breaks it: a bot told Gmail did not answer, and to try again, a mail that may have gone.
  it('answers a send Gmail did not confirm as one that may have gone', async () => {
    const calls = new GmailCallResolver(
      gmailProviderFake(),
      tokenSealerFake({ open: () => 'refresh' }),
      gmailConnectionRepositoryFake(),
      clock,
    );
    const lost = new GmailSendUnconfirmedError('Gmail unreachable');
    await expect(calls.call(CONNECTION, () => Promise.reject(lost))).rejects.toMatchObject({
      code: 'MAIL_015',
      detail: 'Gmail did not confirm this send. Check Sent in Gmail before sending again.',
      cause: lost,
    });
  });

  // What breaks it: a deadline and a dropped connection logged alike, so nobody can tell which.
  it.each([
    [
      'a deadline',
      new DOMException('The operation timed out', 'TimeoutError'),
      'The operation timed out',
    ],
    [
      'a dropped connection',
      new TypeError('fetch failed', { cause: new Error('other side closed') }),
      'other side closed',
    ],
  ])('leaves what kept Gmail from confirming a send for the log: %s', async (_, lost, reason) => {
    const token = new Response(JSON.stringify({ access_token: 'ya29.token' }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token).mockRejectedValueOnce(lost));
    const calls = new GmailCallResolver(
      new GmailGateway(
        new ConfigService({
          'mail.googleOauthBaseUrl': 'https://oauth2.example.test',
          'mail.gmailApiBaseUrl': 'https://gmail.example.test',
        }),
      ),
      tokenSealerFake({ open: () => 'refresh' }),
      gmailConnectionRepositoryFake(),
      clock,
    );
    const failure = await calls
      .call(CONNECTION, (provider, grant) => provider.sendDraft(grant, 'd1'))
      .catch((error: unknown) => error);
    expect(mailUnconfirmedLog({ sendId: 'send-1', failure })).toMatchObject({
      error: 'Gmail unreachable',
      reason,
    });
  });
});
