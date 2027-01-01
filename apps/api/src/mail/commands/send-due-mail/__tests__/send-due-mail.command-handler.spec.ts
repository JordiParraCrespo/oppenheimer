import { Logger } from '@nestjs/common';
import { AppError, FakeClock, Time } from '@oppenheimer/backend-core';
import type { MailPlan } from '@oppenheimer/shared';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  gmailCallResolverFake,
  mailComposeResolverFake,
} from '../../../__tests__/mail-collaborators.spec-support';
import {
  gmailProviderFake,
  mailSendRepositoryFake,
} from '../../../__tests__/mail-ports.spec-support';
import type { MailComposeResolver } from '../../../application/mail-compose.resolver';
import type { MailSendRepositoryPort } from '../../../database/mail-send.repository.port';
import { GmailConnectionEntity } from '../../../domain/gmail-connection.entity';
import { MailErrors } from '../../../domain/mail.errors';
import { MailSendEntity } from '../../../domain/mail-send.entity';
import { GmailSendUnconfirmedError } from '../../../infrastructure/gmail-provider.port';
import { SendDueMailCommand } from '../send-due-mail.command';
import { SendDueMailCommandHandler } from '../send-due-mail.command-handler';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

/**
 * The minute job's sends: each due send is
 * claimed before Gmail is asked, one another writer claimed or cancelled first
 * is skipped, the stored plan is what goes, a failure is recorded and the rest
 * still go, one past the account's daily cap is not sent, and a backlog of
 * more than one batch goes in the same tick. Each send not sent warns once
 * with only its operational fields, and a send that went logs nothing. The
 * claim's races, against a
 * cancel and against an immediate send at the cap, are the integration
 * suite's.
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

function scheduled(
  subject: string,
  connectionId: MailSendEntity['connectionId'] = CONNECTION.id,
): MailSendEntity {
  return MailSendEntity.schedule(
    {
      organizationId: testId('org-1'),
      userId: testId('owner-1'),
      connectionId,
      botId: testId('bot-1'),
      approvalId: `approval-${subject}`,
      kind: 'new',
      accountEmail: 'ana@gmail.test',
      recipients: ['bo@client.test'],
      subject,
    },
    { ...PLAN, subject },
    new Date('2026-10-29T09:00:00Z'),
  );
}

function setup(due: MailSendEntity[]) {
  const sends = mailSendRepositoryFake({
    saveOutcome: vi.fn(async () => undefined),
    findDue: vi.fn<MailSendRepositoryPort['findDue']>(async () => []),
    claimDueUnderCap: vi.fn<MailSendRepositoryPort['claimDueUnderCap']>(async () => ({
      outcome: 'claimed',
    })),
  });
  sends.findDue.mockResolvedValueOnce(due);
  const deliver = vi.fn<MailComposeResolver['deliver']>(async (_provider, _grant, plan) => ({
    messageId: `g-${plan.subject}`,
    threadId: 't1',
  }));
  const gmail = gmailCallResolverFake({
    activeConnection: vi.fn(async () => CONNECTION),
    call: async (connection, run) =>
      run(gmailProviderFake(), { connectionId: connection.id, refreshToken: '1//ana' }),
  });
  const handler = new SendDueMailCommandHandler(
    gmail,
    mailComposeResolverFake({ deliver }),
    sends,
    clock,
  );
  const tick = () => handler.execute(new SendDueMailCommand({ now: NOW }));
  return { tick, sends, deliver };
}

describe('SendDueMailCommandHandler', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends each due mail as its stored plan, once it has claimed it', async () => {
    const send = scheduled('Invoice 42');
    const { tick, sends, deliver } = setup([send]);

    await expect(tick()).resolves.toBe(1);

    // The day the cap counts: the 24 hours before the tick, to the millisecond.
    const dayBefore = new Date('2026-11-30T12:00:00.000Z');
    expect(sends.claimDueUnderCap).toHaveBeenCalledWith(send, dayBefore, 50);
    expect(deliver.mock.calls[0][2]).toMatchObject({ subject: 'Invoice 42' });
    expect(sends.saveOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'sent', gmailMessageId: 'g-Invoice 42', plan: null }),
    );
    expect(send.sentAt).toEqual(NOW);
  });

  it('skips a send another writer claimed or cancelled first', async () => {
    const { tick, sends, deliver } = setup([scheduled('Invoice 42')]);
    sends.claimDueUnderCap.mockResolvedValueOnce({ outcome: 'taken' });

    await expect(tick()).resolves.toBe(0);

    expect(deliver).not.toHaveBeenCalled();
    expect(sends.saveOutcome).not.toHaveBeenCalled();
  });

  it('records a failed send and still sends the rest', async () => {
    const [first, second] = [scheduled('First'), scheduled('Second')];
    const { tick, sends, deliver } = setup([first, second]);
    deliver.mockRejectedValueOnce(new Error('Gmail said no'));

    await expect(tick()).resolves.toBe(1);

    expect(sends.saveOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ id: first.id, status: 'failed' }),
    );
    expect(sends.saveOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ id: second.id, status: 'sent' }),
    );
  });

  // What breaks it: a mail Gmail took recorded as failed, which the person then sends again.
  it('never calls failed a mail Gmail took when saving that goes wrong, and sends the rest', async () => {
    const { error } = spyOnLogs();
    const [first, second] = [scheduled('First'), scheduled('Second')];
    const { tick, sends, deliver } = setup([first, second]);
    const saved: string[] = [];
    sends.saveOutcome.mockImplementation(async (send) => {
      if (send === first) throw new Error('the database went away');
      saved.push(`${send.subject} ${send.status}`);
    });

    await expect(tick()).resolves.toBe(2);

    expect(deliver).toHaveBeenCalledTimes(2);
    expect(first.status).toBe('sent');
    // One try each: the first row is left as its claim wrote it, `sending`.
    expect(sends.saveOutcome).toHaveBeenCalledTimes(2);
    expect(saved).toEqual(['Second sent']);
    expect(error.mock.calls).toStrictEqual([
      [
        {
          message: 'What became of a mail was not saved: its row still says sending',
          sendId: first.id,
          outcome: 'sent',
          error: 'the database went away',
        },
      ],
    ]);
  });

  // What breaks it: a mail whose answer was lost recorded as failed, which the person
  // then sends again, or its recipients and body kept in the row for good.
  it('leaves a send Gmail never confirmed as sending without its message, and sends the rest', async () => {
    const { warn } = spyOnLogs();
    const [first, second] = [scheduled('First'), scheduled('Second')];
    const { tick, sends, deliver } = setup([first, second]);
    deliver.mockRejectedValueOnce(
      new AppError(MailErrors.SEND_UNCONFIRMED, {
        cause: new GmailSendUnconfirmedError('Gmail answered 503', { status: 503 }),
      }),
    );

    await expect(tick()).resolves.toBe(1);

    expect(sends.saveOutcome.mock.calls).toEqual([[first], [second]]);
    expect(first).toMatchObject({ status: 'sending', plan: null, updatedAt: NOW });
    expect(second.status).toBe('sent');
    expect(warn.mock.calls).toStrictEqual([
      [
        {
          message: 'Gmail did not confirm a mail, which may have gone: its row stays sending',
          sendId: first.id,
          error: 'Gmail answered 503',
          reason: null,
        },
      ],
    ]);
  });

  // What breaks it: sending from the account its plan still names, or leaving the row waiting.
  it('records as failed a send whose account was disconnected, and sends the rest', async () => {
    const { warn } = spyOnLogs();
    const [gone, second] = [scheduled('Gone', null), scheduled('Second')];
    const { tick, sends, deliver } = setup([gone, second]);

    await expect(tick()).resolves.toBe(1);

    expect(deliver).toHaveBeenCalledTimes(1);
    expect(sends.saveOutcome.mock.calls).toEqual([[gone], [second]]);
    expect(gone).toMatchObject({ status: 'failed', plan: null });
    expect(second.status).toBe('sent');
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ sendId: gone.id, code: MailErrors.GMAIL_NOT_CONNECTED.code }),
    );
  });

  // What breaks it: one send that cannot be claimed ending the tick, every minute, for everybody.
  it('sends the rest when one cannot be claimed, and leaves that one due', async () => {
    const { error } = spyOnLogs();
    const [first, second] = [scheduled('First'), scheduled('Second')];
    const { tick, sends } = setup([first, second]);
    sends.claimDueUnderCap.mockRejectedValueOnce(new Error('the database refused'));

    await expect(tick()).resolves.toBe(1);

    expect([first.status, second.status]).toEqual(['scheduled', 'sent']);
    expect(sends.saveOutcome).not.toHaveBeenCalledWith(first);
    expect(error.mock.calls).toStrictEqual([
      [
        {
          message: 'A scheduled mail could not be claimed',
          sendId: first.id,
          error: 'the database refused',
        },
      ],
    ]);
  });

  it('sends the rest when a failure cannot be saved either', async () => {
    const { error } = spyOnLogs();
    const [first, second] = [scheduled('First'), scheduled('Second')];
    const { tick, sends, deliver } = setup([first, second]);
    deliver.mockRejectedValueOnce(new Error('Gmail said no'));
    sends.saveOutcome.mockRejectedValueOnce(new Error('the database went away'));

    await expect(tick()).resolves.toBe(1);

    expect(second.status).toBe('sent');
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ sendId: first.id, outcome: 'failed' }),
    );
  });

  it('does not send one past the daily cap, which the claim has recorded as failed', async () => {
    const { tick, sends, deliver } = setup([scheduled('Fifty-first')]);
    sends.claimDueUnderCap.mockResolvedValueOnce({ outcome: 'over_cap', sentInWindow: 50 });

    await expect(tick()).resolves.toBe(0);

    expect(deliver).not.toHaveBeenCalled();
    expect(sends.saveOutcome).not.toHaveBeenCalled();
  });

  it('takes another batch in the same tick while a full one came back', async () => {
    const batch = Array.from({ length: 50 }, (_, i) => scheduled(`Batch ${i}`));
    const { tick, sends } = setup(batch);
    sends.findDue.mockResolvedValueOnce([scheduled('Fifty-first')]);

    await expect(tick()).resolves.toBe(51);
    expect(sends.findDue).toHaveBeenCalledTimes(2);
  });

  // What breaks it: a slow Gmail holding one tick past the next one's start.
  it.each([
    ['takes another batch at 45 seconds', 45_000, 2],
    ['leaves the rest to the next tick once those are spent', 45_001, 1],
  ])('%s', async (_, spent, reads) => {
    const batch = Array.from({ length: 50 }, (_, i) => scheduled(`Batch ${i}`));
    const { tick, sends, deliver } = setup(batch);
    const passed = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    deliver.mockImplementationOnce(async () => {
      passed.mockReturnValue(1_000 + spent);
      return { messageId: 'g-slow', threadId: 't1' };
    });

    await expect(tick()).resolves.toBe(50);
    expect(sends.findDue).toHaveBeenCalledTimes(reads);
  });
});

function spyOnLogs() {
  return {
    log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
}

describe('what sending due mail logs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('warns once per failed send with the send, the code and the error title, never the detail or the mail', async () => {
    const logs = spyOnLogs();
    const [first, second] = [scheduled('First'), scheduled('Second')];
    const { tick, deliver } = setup([first, second]);
    const refused = new AppError(MailErrors.RECIPIENTS_REFUSED, {
      detail: '"bo@client.test" is not an email address',
    });
    deliver.mockRejectedValueOnce(refused).mockRejectedValueOnce(new Error('relay down'));

    await expect(tick()).resolves.toBe(0);

    // Exactly these fields: not the detail, the recipients, the subject or the body.
    expect(logs.warn).toHaveBeenCalledTimes(2);
    expect(logs.warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A scheduled mail was not sent',
          sendId: first.id,
          code: 'MAIL_010',
          error: MailErrors.RECIPIENTS_REFUSED.message,
        },
      ],
      [
        {
          message: 'A scheduled mail was not sent',
          sendId: second.id,
          code: undefined,
          error: 'relay down',
        },
      ],
    ]);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('warns once with the send and the window count for one past the daily cap', async () => {
    const logs = spyOnLogs();
    const send = scheduled('Fifty-first');
    const { tick, sends } = setup([send]);
    sends.claimDueUnderCap.mockResolvedValueOnce({ outcome: 'over_cap', sentInWindow: 50 });

    await tick();

    expect(logs.warn).toHaveBeenCalledTimes(1);
    expect(logs.warn.mock.calls[0]).toStrictEqual([
      {
        message: 'A scheduled mail was not sent: the account is at its daily limit',
        sendId: send.id,
        sentInWindow: 50,
      },
    ]);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('logs nothing for a send it sent or one another writer took first', async () => {
    const logs = spyOnLogs();
    const { tick, sends } = setup([scheduled('Sent'), scheduled('Taken')]);
    sends.claimDueUnderCap
      .mockResolvedValueOnce({ outcome: 'claimed' })
      .mockResolvedValueOnce({ outcome: 'taken' });

    await expect(tick()).resolves.toBe(1);

    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});
