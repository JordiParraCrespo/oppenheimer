import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { MAIL_SUBJECT_MAX, type MailPlan } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { gmailCallResolverFake } from '../../../__tests__/mail-collaborators.spec-support';
import { mailSendRepositoryFake } from '../../../__tests__/mail-ports.spec-support';
import { GmailConnectionEntity } from '../../../domain/gmail-connection.entity';
import type { MailSendEntity } from '../../../domain/mail-send.entity';
import { ScheduleMailCommand } from '../schedule-mail.command';
import { ScheduleMailCommandHandler } from '../schedule-mail.command-handler';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

/**
 * Scheduling: a yes keeps
 * the plan to send at its time, once per approval; a time already past when
 * the yes lands is refused (`MAIL_016`), as is a file from the chat, which
 * cannot wait (`MAIL_018`).
 */
const CONNECTION = GmailConnectionEntity.connect({
  organizationId: testId('org-1'),
  userId: testId('owner-1'),
  googleSubject: 'sub-1',
  accountEmail: 'ana@gmail.test',
  label: 'Personal',
  refreshTokenSealed: Buffer.from('sealed'),
  scopes: [],
});

const PLAN: MailPlan = {
  kind: 'new',
  connectionId: CONNECTION.id,
  accountEmail: 'ana@gmail.test',
  from: { email: 'ana@gmail.test', name: 'Ana' },
  to: ['bo@client.test'],
  cc: [],
  bcc: [],
  recipientsFromMail: false,
  subject: 'Invoice 42',
  body: 'Paid',
  signature: true,
  original: null,
  threadId: null,
  attachments: [],
  draftId: null,
  draftMessageId: null,
};

function setup(prior?: MailSendEntity) {
  const sends = mailSendRepositoryFake({
    findByApproval: async () => (prior ? Some(prior) : None),
    claim: async () => true,
  });
  const gmail = gmailCallResolverFake({ activeConnection: vi.fn(async () => CONNECTION) });
  const handler = new ScheduleMailCommandHandler(gmail, sends, clock);
  const schedule = (sendAt: Date, plan: MailPlan = PLAN) =>
    handler.execute(
      new ScheduleMailCommand({
        scope: emptyScope(testId('owner-1'), testId('org-1')),
        plan,
        sendAt,
        approvalId: 'approval-1',
        botId: testId('bot-1'),
      }),
    );
  return { schedule, sends };
}

const inAnHour = () => clock.now().add(Duration.hours(1)).toDate();

describe('ScheduleMailCommandHandler', () => {
  it('keeps the plan to send at its time', async () => {
    const { schedule, sends } = setup();
    const at = inAnHour();

    const id = await schedule(at);

    const [send] = sends.claim.mock.calls[0];
    expect(send).toMatchObject({ id, status: 'scheduled', scheduledFor: at, plan: PLAN });
  });

  // What breaks it: a subject longer than its column, refused by the database after the approval.
  it('records the subject up to the 998 characters its column holds', async () => {
    const { schedule, sends } = setup();

    await schedule(inAnHour(), { ...PLAN, subject: 's'.repeat(MAIL_SUBJECT_MAX + 1) });

    const [send] = sends.claim.mock.calls[0];
    expect(send.subject).toBe('s'.repeat(998));
  });

  it('answers a retried approval with the send it already scheduled', async () => {
    const first = setup();
    await first.schedule(inAnHour());
    const [prior] = first.sends.claim.mock.calls[0];

    const retry = setup(prior);
    await expect(retry.schedule(inAnHour())).resolves.toBe(prior.id);
    expect(retry.sends.claim).not.toHaveBeenCalled();
  });

  it('refuses a time already past with MAIL_016 and an image from the chat with MAIL_018', async () => {
    const { schedule, sends } = setup();

    await expect(
      schedule(clock.now().subtract(Duration.seconds(1)).toDate()),
    ).rejects.toMatchObject({ code: 'MAIL_016' });
    await expect(
      schedule(inAnHour(), {
        ...PLAN,
        attachments: [
          {
            source: 'chat',
            attachmentId: '7c2f0d2e-4c39-4d8e-9a11-0f5b2b6f1a10',
            filename: 'receipt.png',
            mimeType: 'image/png',
            sizeBytes: 3,
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'MAIL_018' });
    expect(sends.claim).not.toHaveBeenCalled();
  });
});
