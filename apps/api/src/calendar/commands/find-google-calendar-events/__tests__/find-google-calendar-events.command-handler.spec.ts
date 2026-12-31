import { Logger } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  calendarConnectionRepositoryFake,
  calendarProviderFake,
  tokenSealerFake,
} from '../../../__tests__/calendar-ports.spec-support';
import { GoogleCalendarReadResolver } from '../../../application/google-calendar-read.resolver';
import type { CalendarConnectionRepositoryPort } from '../../../database/calendar-connection.repository.port';
import { CalendarErrors } from '../../../domain/calendar.errors';
import { CalendarConnectionEntity } from '../../../domain/calendar-connection.entity';
import {
  CalendarGrantRevokedError,
  type CalendarProviderPort,
  type CalendarReadGrant,
  type ProviderEventsRead,
} from '../../../infrastructure/calendar-provider.port';
import type { TokenSealerPort } from '../../../infrastructure/token-sealer.port';
import { FindGoogleCalendarEventsCommand } from '../find-google-calendar-events.command';
import { FindGoogleCalendarEventsCommandHandler } from '../find-google-calendar-events.command-handler';

const NOW = new Date('2026-12-01T12:00:00.000Z');

/**
 * Every account read at once, each failing on its own. What breaks if this
 * regresses: one revoked or unreachable account blanks the whole Google layer,
 * a revoked grant is asked again on every read (also when a quota stopped the
 * others), a legacy row never gets its subject, a quota that stopped every
 * account reads as an empty month, or a write that failed goes unheard.
 * The real Postgres side of the same is `calendar.integration.spec.ts`.
 */
const ORG = newId<OrganizationId>();
const USER = newId<UserId>();
const scope: AccessScope = {
  userId: USER,
  organizationId: ORG,
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const range = { from: '2026-10-01', to: '2026-10-31', timeZone: 'Europe/Madrid' };

function account(email: string, accountSubject: string | null = email): CalendarConnectionEntity {
  return CalendarConnectionEntity.connect({
    organizationId: ORG,
    userId: USER,
    accountEmail: email,
    accountSubject,
    colorIndex: 0,
    refreshTokenSealed: Buffer.from(email),
    scopes: [],
  });
}

const meeting = (id: string) => ({
  id,
  title: id,
  date: '2026-10-05',
  allDay: false,
  startTime: '09:00',
  endTime: '10:00',
  busy: true,
  url: null,
  meetingUrl: null,
  dedupeKey: `${id}|2026-10-05T07:00:00.000Z`,
});

function build(
  rows: CalendarConnectionEntity[],
  answer: (email: string) => Promise<ProviderEventsRead>,
  {
    open = (sealed) => sealed.toString(),
    ...writes
  }: Partial<
    Pick<TokenSealerPort, 'open'> &
      Pick<CalendarConnectionRepositoryPort, 'markRevoked' | 'fillSubject'>
  > = {},
) {
  const connections = calendarConnectionRepositoryFake({
    findAllOwn: async () => rows,
    markRevoked: async () => undefined,
    fillSubject: async () => undefined,
    ...writes,
  });
  const provider: Pick<CalendarProviderPort, 'isConfigured' | 'listEvents'> = {
    isConfigured: () => true,
    listEvents: vi.fn((grant: CalendarReadGrant) => answer(grant.refreshToken)),
  };
  const sealer: Pick<TokenSealerPort, 'isConfigured' | 'open'> = {
    isConfigured: () => true,
    open,
  };
  const handler = new FindGoogleCalendarEventsCommandHandler(
    new GoogleCalendarReadResolver(
      calendarProviderFake(provider),
      tokenSealerFake(sealer),
      connections,
    ),
    connections,
  );
  return {
    connections,
    provider,
    read: () => handler.execute(new FindGoogleCalendarEventsCommand({ scope, range })),
  };
}

describe('FindGoogleCalendarEventsCommandHandler', () => {
  afterEach(() => vi.restoreAllMocks());

  it('leaves the other accounts’ events when one is revoked, and marks only that one', async () => {
    const work = account('work');
    const home = account('home');
    const { connections, read } = build([work, home], async (email) => {
      if (email === 'work') throw new CalendarGrantRevokedError('invalid_grant');
      return { events: [meeting('dentist')], account: null, stoppedShort: false };
    });

    const result = await read();

    expect(result.accounts).toEqual([
      { id: work.id, status: 'revoked', stoppedShort: false },
      { id: home.id, status: 'ok', stoppedShort: false },
    ]);
    expect(result.events).toEqual([{ connectionId: home.id, event: meeting('dentist') }]);
    expect(connections.markRevoked).toHaveBeenCalledExactlyOnceWith(work);
    expect(connections.fillSubject).not.toHaveBeenCalled();
  });

  it('draws a meeting both accounts hold once, from the oldest account, and an error marks only its account', async () => {
    const work = account('work');
    const home = account('home');
    const flaky = account('flaky');
    const { read } = build([work, home, flaky], async (email) => {
      if (email === 'flaky') throw new Error('socket hang up');
      return {
        events: [meeting('standup'), meeting(`${email}-only`)],
        account: null,
        stoppedShort: false,
      };
    });

    const result = await read();

    expect(result.events.map(({ connectionId, event }) => [connectionId, event.id])).toEqual([
      [work.id, 'standup'],
      [work.id, 'work-only'],
      [home.id, 'home-only'],
    ]);
    expect(result.accounts.map(({ status }) => status)).toEqual(['ok', 'ok', 'error']);
  });

  it('says which account’s events were cut short, and still answers the ones read', async () => {
    const work = account('work');
    const home = account('home');
    const { read } = build([work, home], async (email) => ({
      events: [meeting(`${email}-only`)],
      stoppedShort: email === 'work',
      account: null,
    }));

    const result = await read();

    expect(result.events).toHaveLength(2);
    expect(result.accounts).toEqual([
      { id: work.id, status: 'ok', stoppedShort: true },
      { id: home.id, status: 'ok', stoppedShort: false },
    ]);
  });

  it('does not ask Google for an account already revoked', async () => {
    const gone = account('gone');
    gone.revoke(NOW);
    const { connections, provider, read } = build([gone], async () => ({
      events: [],
      account: null,
      stoppedShort: false,
    }));

    await expect(read()).resolves.toEqual({
      events: [],
      accounts: [{ id: gone.id, status: 'revoked', stoppedShort: false }],
    });
    expect(provider.listEvents).not.toHaveBeenCalled();
    expect(connections.markRevoked).not.toHaveBeenCalled();
  });

  it('marks an account revoked when its token was sealed under a key since replaced', async () => {
    const work = account('work');
    const { connections, read, provider } = build(
      [work],
      async () => ({ events: [], account: null, stoppedShort: false }),
      {
        open: () => {
          throw new Error('bad decrypt');
        },
      },
    );

    await expect(read()).resolves.toMatchObject({
      accounts: [{ id: work.id, status: 'revoked' }],
    });
    expect(connections.markRevoked).toHaveBeenCalledExactlyOnceWith(work);
    expect(provider.listEvents).not.toHaveBeenCalled();
  });

  it('keys a row kept without a subject from the ID token a refresh returns, and no other', async () => {
    const legacy = account('legacy', null);
    const keyed = account('keyed');
    const { connections, read } = build([legacy, keyed], async () => ({
      events: [],
      stoppedShort: false,
      account: { subject: 'sub-legacy', email: 'legacy' },
    }));

    await read();

    expect(connections.fillSubject).toHaveBeenCalledExactlyOnceWith(legacy, 'sub-legacy');
    expect(connections.markRevoked).not.toHaveBeenCalled();
  });

  it('answers the events of an account it could not key, and logs it', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const legacy = account('legacy', null);
    const { read } = build(
      [legacy],
      async () => ({
        events: [meeting('dentist')],
        stoppedShort: false,
        account: { subject: 'sub-legacy', email: 'legacy' },
      }),
      { fillSubject: () => Promise.reject(new Error('connection reset')) },
    );

    await expect(read()).resolves.toMatchObject({ accounts: [{ id: legacy.id, status: 'ok' }] });

    expect(warn).toHaveBeenCalledExactlyOnceWith({
      message: 'Google Calendar account left without its subject',
      connectionId: legacy.id,
      error: expect.stringContaining('connection reset'),
    });
  });

  // What breaks this: a mark that failed read as made, so the person is never told
  // why; or the first failure answering before the other accounts are written.
  it('raises a mark that failed, once every other account is recorded', async () => {
    const [lost, gone, legacy] = [account('lost'), account('gone'), account('legacy', null)];
    const written: string[] = [];
    const later = async (connection: CalendarConnectionEntity) => {
      await new Promise((resolve) => setImmediate(resolve));
      written.push(connection.accountEmail);
    };
    const { read } = build(
      [lost, gone, legacy],
      async (email) => {
        if (email !== 'legacy') throw new CalendarGrantRevokedError('invalid_grant');
        const subject = { subject: 'sub-legacy', email };
        return { events: [], stoppedShort: false, account: subject };
      },
      {
        markRevoked: (connection) =>
          connection === lost ? Promise.reject(new Error('database gone')) : later(connection),
        fillSubject: later,
      },
    );

    await expect(read()).rejects.toThrow('database gone');

    expect(written).toEqual(['gone', 'legacy']);
  });

  it('answers CALENDAR_010 only when Google’s quota stopped every account it asked', async () => {
    const limited = () => Promise.reject(new AppError(CalendarErrors.GOOGLE_RATE_LIMITED));
    await expect(build([account('a'), account('b')], limited).read()).rejects.toMatchObject({
      code: 'CALENDAR_010',
    });

    const some = build([account('a'), account('b')], (email) =>
      email === 'a'
        ? limited()
        : Promise.resolve({ events: [], account: null, stoppedShort: false }),
    );
    await expect(some.read()).resolves.toMatchObject({
      accounts: [{ status: 'error' }, { status: 'ok' }],
    });
  });

  it('marks the account whose grant is gone before it answers CALENDAR_010 for the others', async () => {
    const gone = account('gone');
    const { connections, read } = build([gone, account('busy')], (email) =>
      Promise.reject(
        email === 'gone'
          ? new CalendarGrantRevokedError('invalid_grant')
          : new AppError(CalendarErrors.GOOGLE_RATE_LIMITED),
      ),
    );

    await expect(read()).rejects.toMatchObject({ code: 'CALENDAR_010' });
    expect(connections.markRevoked).toHaveBeenCalledExactlyOnceWith(gone);
  });
});
