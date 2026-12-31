import { Logger } from '@nestjs/common';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import type { OrganizationId } from '@oppenheimer/shared';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../__tests__/port-fake.spec-support';
import { watchedSubjectsFake } from '../../../../inbound-events/__tests__/inbound-events-ports.spec-support';
import type { WatchedSubject } from '../../../../inbound-events/domain/watched-subject.types';
import {
  gmailConnectionRepositoryFake,
  gmailProviderFake,
  tokenSealerFake,
} from '../../../__tests__/mail-ports.spec-support';
import { GmailCallResolver } from '../../../application/gmail-call.resolver';
import { MailTrackResolver } from '../../../application/mail-track.resolver';
import { MailWatchResolver } from '../../../application/mail-watch.resolver';
import type { GmailConnectionRepositoryPort } from '../../../database/gmail-connection.repository.port';
import type { MailWatchStateRepositoryPort } from '../../../database/mail-watch-state.repository.port';
import { GmailConnectionEntity } from '../../../domain/gmail-connection.entity';
import { MailErrors } from '../../../domain/mail.errors';
import {
  GmailGrantRevokedError,
  type GmailProviderPort,
} from '../../../infrastructure/gmail-provider.port';
import { PollWatchedMailCommand } from '../poll-watched-mail.command';
import { PollWatchedMailCommandHandler } from '../poll-watched-mail.command-handler';

/**
 * What the watched-mail poll logs: an account it could not read warns once
 * with the connection and the error's title, a tracked watch it could not
 * read warns once with the connection and its trigger, and a poll that read
 * everything logs nothing. What breaks this: a second line for one failure,
 * the account's address (a refusal's detail), a watch's query or the mail in
 * the record, or a line for a read that went. The poll, the watch and track
 * reads and the Gmail call are the real code; Gmail and the rows are offline
 * doubles that throw on any call a case does not expect. What a failure
 * records on the account is `poll-watched-mail.tracked.spec.ts`.
 */

const guarded = watchUnexpectedCalls();

afterEach(() => {
  vi.restoreAllMocks();
});

const NOW = new Date('2026-12-21T12:00:00Z');
const clock = new FakeClock(Time.fromDate(NOW));
const SHIPMENTS = {
  keyAfter: 'shipment',
  states: ['delivered', 'out for delivery', 'shipped'],
  reconcileDays: 3,
};

function connection(accountEmail: string): GmailConnectionEntity {
  return GmailConnectionEntity.connect({
    organizationId: testId('org-1'),
    userId: testId('owner-1'),
    googleSubject: `sub-${accountEmail}`,
    accountEmail,
    label: 'Personal',
    refreshTokenSealed: Buffer.from('sealed'),
    scopes: [],
    historyId: null,
  });
}

/** Gmail, offline: each account's current mark, or what reading it throws, and the catch-up's answer. */
function gmail(answers: {
  currentHistoryId: GmailProviderPort['currentHistoryId'];
  search?: GmailProviderPort['search'];
}) {
  return guarded(
    gmailProviderFake({
      search: answers.search,
      currentHistoryId: answers.currentHistoryId,
    }),
  );
}

const sealer = () =>
  guarded(
    tokenSealerFake({
      open: () => 'refresh',
    }),
  );

function connectionRows(read: GmailConnectionEntity[]) {
  return guarded(
    gmailConnectionRepositoryFake({
      markHistory: vi.fn<GmailConnectionRepositoryPort['markHistory']>(async () => true),
      forgetHistoryExcept: vi.fn<GmailConnectionRepositoryPort['forgetHistoryExcept']>(
        async () => 0,
      ),
      findManyForSystem: vi.fn<GmailConnectionRepositoryPort['findManyForSystem']>(async (ids) =>
        read.filter((row) => ids.includes(row.id)),
      ),
      recordWatchRead: vi.fn<GmailConnectionRepositoryPort['recordWatchRead']>(
        async () => undefined,
      ),
      recordWatchFailure: vi.fn<GmailConnectionRepositoryPort['recordWatchFailure']>(
        async () => undefined,
      ),
      markRevoked: vi.fn<GmailConnectionRepositoryPort['markRevoked']>(async () => undefined),
    }),
  );
}

function ledger(): MailWatchStateRepositoryPort {
  return {
    findMany: vi.fn<MailWatchStateRepositoryPort['findMany']>(async () => []),
    write: vi.fn<MailWatchStateRepositoryPort['write']>(async () => true),
  };
}

function subject(read: GmailConnectionEntity, tracked: WatchedSubject['tracked'] = []) {
  return {
    organizationId: testId<OrganizationId>('org-1'),
    subjectRef: read.id,
    filters: [null],
    tracked,
  };
}

/** The poll over the real reads; the bus is Nest's class, not a port. */
function poller(
  provider: GmailProviderPort,
  rows: GmailConnectionRepositoryPort,
  watched: WatchedSubject[],
) {
  const calls = new GmailCallResolver(provider, sealer(), rows, clock);
  const hub = guarded(commandBusFake());
  return new PollWatchedMailCommandHandler(
    guarded(watchedSubjectsFake({ findWatchedSubjects: async () => watched })),
    hub,
    new MailWatchResolver(calls),
    new MailTrackResolver(calls, hub, ledger()),
    rows,
  );
}

function spyOnLogs() {
  return {
    log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
}

describe('what the watched-mail poll logs', () => {
  it('warns once per account it could not read, with the error’s title and never the address in its detail', async () => {
    const logs = spyOnLogs();
    const revoked = connection('ana@gmail.test');
    const down = connection('bo@gmail.test');
    const rows = connectionRows([revoked, down]);
    const provider = gmail({
      currentHistoryId: async (grant) => {
        if (grant.connectionId === revoked.id) throw new GmailGrantRevokedError('invalid_grant');
        throw new Error('socket hang up');
      },
    });

    await expect(
      poller(provider, rows, [subject(revoked), subject(down)]).execute(
        new PollWatchedMailCommand({ now: NOW }),
      ),
    ).resolves.toBe(0);

    // The accounts are read side by side, so the lines come in either order.
    expect(logs.warn).toHaveBeenCalledTimes(2);
    expect(logs.warn.mock.calls).toEqual(
      expect.arrayContaining([
        [
          {
            message: 'A watched Gmail account could not be read',
            connectionId: revoked.id,
            error: MailErrors.GMAIL_NOT_CONNECTED.message,
          },
        ],
        [
          {
            message: 'A watched Gmail account could not be read',
            connectionId: down.id,
            error: MailErrors.GMAIL_UNAVAILABLE.message,
          },
        ],
      ]),
    );
    for (const [record] of logs.warn.mock.calls) {
      expect(Object.keys(record as object).sort()).toEqual(['connectionId', 'error', 'message']);
      expect(JSON.stringify(record)).not.toContain('@gmail.test');
    }
    expect(rows.recordWatchFailure).toHaveBeenCalledTimes(2);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('names a database error on an account by its code, without the value it quotes', async () => {
    const logs = spyOnLogs();
    const read = connection('ana@gmail.test');
    const rows = connectionRows([read]);
    rows.markHistory.mockRejectedValue(
      Object.assign(new Error('bad value: "payroll for Ana"'), {
        code: '22P02',
        severity: 'ERROR',
      }),
    );

    await poller(gmail({ currentHistoryId: async () => '100' }), rows, [subject(read)]).execute(
      new PollWatchedMailCommand({ now: NOW }),
    );

    expect(logs.warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A watched Gmail account could not be read',
          connectionId: read.id,
          error: 'database error 22P02',
        },
      ],
    ]);
  });

  it('warns once for a tracked watch it could not read, naming its trigger and not its query, and not again for the account', async () => {
    const logs = spyOnLogs();
    const read = connection('ana@gmail.test');
    const rows = connectionRows([read]);
    const provider = gmail({
      currentHistoryId: async () => '100',
      search: async () => {
        throw new Error('backend error');
      },
    });
    const watch = { triggerId: 'trigger-1', query: 'from:carrier.test', track: SHIPMENTS };

    await poller(provider, rows, [subject(read, [watch])]).execute(
      new PollWatchedMailCommand({ now: NOW }),
    );

    expect(logs.warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A tracked mail watch could not be read',
          connectionId: read.id,
          triggerId: 'trigger-1',
          error: MailErrors.GMAIL_UNAVAILABLE.message,
        },
      ],
    ]);
    expect(rows.recordWatchFailure).toHaveBeenCalledTimes(1);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('logs nothing for a poll that read every account and every tracked watch', async () => {
    const logs = spyOnLogs();
    const read = connection('ana@gmail.test');
    const rows = connectionRows([read]);
    const provider = gmail({
      currentHistoryId: async () => '100',
      search: async () => ({ messages: [], nextPageToken: null, resultSizeEstimate: 0 }),
    });
    const watch = { triggerId: 'trigger-1', query: 'from:carrier.test', track: SHIPMENTS };

    await expect(
      poller(provider, rows, [subject(read, [watch])]).execute(
        new PollWatchedMailCommand({ now: NOW }),
      ),
    ).resolves.toBe(0);

    expect(rows.recordWatchRead).toHaveBeenCalledTimes(1);
    expect(rows.recordWatchFailure).not.toHaveBeenCalled();
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});
