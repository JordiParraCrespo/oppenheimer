import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { queueFake } from '../../__tests__/store-fakes.spec-support';
import { GmailCallResolver } from '../application/gmail-call.resolver';
import { PollWatchedMailCommand } from '../commands/poll-watched-mail/poll-watched-mail.command';
import { SendDueMailCommand } from '../commands/send-due-mail/send-due-mail.command';
import { UpdateGmailConnectionCommand } from '../commands/update-gmail-connection/update-gmail-connection.command';
import { UpdateGmailConnectionCommandHandler } from '../commands/update-gmail-connection/update-gmail-connection.command-handler';
import { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import { toGmailDelivery } from '../infrastructure/gmail-event-normalizer.util';
import { GmailGrantRevokedError } from '../infrastructure/gmail-provider.port';
import { MailMinuteProcessor } from '../infrastructure/mail-minute.processor';
import {
  gmailConnectionRepositoryFake,
  gmailProviderFake,
  tokenSealerFake,
} from './mail-ports.spec-support';

/**
 * A Gmail account's changes are dated by the module's clock. What breaks it: a
 * change that keeps the account's old date, or one dated by another clock.
 */
const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

const account = () =>
  GmailConnectionEntity.connect({
    organizationId: testId('org-1'),
    userId: testId('owner-1'),
    googleSubject: 'sub-1',
    accountEmail: 'ana@gmail.test',
    label: 'Personal',
    refreshTokenSealed: Buffer.from('sealed'),
    scopes: [],
  });

describe('the date of a Gmail account’s change', () => {
  it('is when it was renamed', async () => {
    const held = account();
    const connections = gmailConnectionRepositoryFake({
      findOwnById: async () => Some(held),
      saveLabel: async () => undefined,
    });

    await new UpdateGmailConnectionCommandHandler(connections, clock).execute(
      new UpdateGmailConnectionCommand({
        scope: emptyScope(testId('owner-1'), testId('org-1')),
        connectionId: held.id,
        input: { label: 'Work' },
      }),
    );

    expect(held).toMatchObject({ label: 'Work', updatedAt: NOW });
  });

  it('is when Google refused its grant, which is when it was disconnected', async () => {
    const held = account();
    const calls = new GmailCallResolver(
      gmailProviderFake(),
      tokenSealerFake({ open: () => 'refresh' }),
      gmailConnectionRepositoryFake({ markRevoked: async () => undefined }),
      clock,
    );
    const refused = new GmailGrantRevokedError('invalid_grant');

    await expect(calls.call(held, () => Promise.reject(refused))).rejects.toMatchObject({
      code: 'MAIL_001',
    });

    expect(held).toMatchObject({ isActive: false, disconnectedAt: NOW, updatedAt: NOW });
  });
});

describe('the date of a mail handed to the hub', () => {
  // What breaks it: Gmail's own time lost, so an old mail reads as new.
  it('is Gmail’s, or the poll’s when Gmail gives none', () => {
    const sentAt = new Date('2026-12-01T11:00:00.000Z');
    const mail = (id: string, date: Date | null) => ({
      id,
      threadId: 't1',
      from: 'bo@client.test',
      to: 'ana@gmail.test',
      subject: 'Invoice 42',
      snippet: '',
      labelIds: [],
      cc: '',
      attachments: [],
      date,
    });

    const { messages } = toGmailDelivery(
      account(),
      [mail('m1', sentAt), mail('m2', null)],
      [],
      NOW,
    );

    expect(messages.map(({ date }) => date)).toEqual([sentAt.toISOString(), NOW.toISOString()]);
  });
});

describe('MailMinuteProcessor', () => {
  // What breaks it: a mail due between the two reads sent by neither tick's count.
  it('sends and polls as of one instant', async () => {
    const commandBus = commandBusFake(async () => 1);
    const processor = new MailMinuteProcessor(commandBus, queueFake({}), clock);

    await expect(processor.process()).resolves.toEqual({ sent: 1, delivered: 1 });

    const [send, poll] = vi.mocked(commandBus.execute).mock.calls.map(([command]) => command);
    expect(send).toBeInstanceOf(SendDueMailCommand);
    expect(poll).toBeInstanceOf(PollWatchedMailCommand);
    expect([send, poll]).toMatchObject([{ now: NOW }, { now: NOW }]);
  });
});
