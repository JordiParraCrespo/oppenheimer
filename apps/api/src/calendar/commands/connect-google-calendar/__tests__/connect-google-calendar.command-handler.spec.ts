import type { AccessScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import {
  GOOGLE_CALENDAR_ACCOUNTS_MAX,
  type OrganizationId,
  type UserId,
} from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { googleConnectStateResolverFake } from '../../../__tests__/calendar-collaborators.spec-support';
import {
  calendarRejectionOf,
  expectCalendarError,
} from '../../../__tests__/calendar-errors.spec-support';
import {
  calendarConnectionRepositoryFake,
  calendarProviderFake,
  tokenSealerFake,
} from '../../../__tests__/calendar-ports.spec-support';
import {
  CalendarGoogleAccountLimitReachedError,
  CalendarGoogleGrantRefusedError,
  CalendarGoogleNotConfiguredError,
} from '../../../application/calendar-errors.factory';
import type { GoogleConnectStateResolver } from '../../../application/google-connect-state.resolver';
import type { CalendarConnectionRepositoryPort } from '../../../database/calendar-connection.repository.port';
import { CalendarErrors } from '../../../domain/calendar.errors';
import { CalendarConnectionEntity } from '../../../domain/calendar-connection.entity';
import {
  type CalendarGrant,
  type CalendarProviderPort,
  GOOGLE_CALENDAR_SCOPE,
} from '../../../infrastructure/calendar-provider.port';
import type { TokenSealerPort } from '../../../infrastructure/token-sealer.port';
import { ConnectGoogleCalendarCommand } from '../connect-google-calendar.command';
import { ConnectGoogleCalendarCommandHandler } from '../connect-google-calendar.command-handler';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const EARLIER = new Date('2026-11-30T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

/**
 * Which row a fresh grant lands on. What breaks if this regresses: reconnecting
 * an account adds a second copy of it (or takes a new colour), a row kept
 * before subjects were never gets one, a grant with no ID token is stored
 * unkeyed, or a sixth account gets in. The index that backs the last two is
 * `calendar.integration.spec.ts`'s.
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

const GRANT: CalendarGrant = {
  refreshToken: '1//fresh',
  account: { subject: 'sub-work', email: 'ana@work.example' },
  scopes: ['openid', 'email', GOOGLE_CALENDAR_SCOPE],
};

function held(
  props: Partial<Parameters<typeof CalendarConnectionEntity.connect>[0]> = {},
): CalendarConnectionEntity {
  return CalendarConnectionEntity.connect({
    organizationId: ORG,
    userId: USER,
    accountEmail: 'ana@home.example',
    accountSubject: 'sub-home',
    colorIndex: 0,
    refreshTokenSealed: Buffer.from('old'),
    scopes: [GOOGLE_CALENDAR_SCOPE],
    ...props,
  });
}

function build(
  rows: CalendarConnectionEntity[],
  grant: CalendarGrant | Error = GRANT,
  { configured = true } = {},
) {
  const connections: Pick<CalendarConnectionRepositoryPort, 'findAllOwn' | 'insert' | 'saveGrant'> =
    {
      findAllOwn: vi.fn(async () => rows),
      insert: vi.fn(async (_connection, limit) =>
        rows.length >= limit ? 'limit_reached' : 'inserted',
      ),
      saveGrant: vi.fn(async () => undefined),
    };
  const provider: Pick<CalendarProviderPort, 'isConfigured' | 'exchange'> = {
    isConfigured: () => configured,
    exchange: vi.fn(async () => {
      if (grant instanceof Error) throw grant;
      return grant;
    }),
  };
  const sealer: Pick<TokenSealerPort, 'isConfigured' | 'seal'> = {
    isConfigured: () => true,
    seal: (token: string) => Buffer.from(`sealed:${token}`),
  };
  const states: Pick<GoogleConnectStateResolver, 'redeem'> = {
    redeem: vi.fn(async () => undefined),
  };
  const handler = new ConnectGoogleCalendarCommandHandler(
    calendarProviderFake(provider),
    tokenSealerFake(sealer),
    calendarConnectionRepositoryFake(connections),
    googleConnectStateResolverFake(states),
    clock,
  );
  const connect = () =>
    handler.execute(new ConnectGoogleCalendarCommand({ scope, input: { code: 'c', state: 's' } }));
  return { connections, states, connect };
}

describe('ConnectGoogleCalendarCommandHandler', () => {
  it('adds another account in the lowest colour the person’s others leave free', async () => {
    const { connections, connect } = build([
      held({ colorIndex: 0 }),
      held({ accountSubject: 'sub-x', colorIndex: 2 }),
    ]);

    await connect();

    const [added, limit] = vi.mocked(connections.insert).mock.calls[0];
    expect(limit).toBe(GOOGLE_CALENDAR_ACCOUNTS_MAX);
    expect([added.accountSubject, added.accountEmail, added.colorIndex]).toEqual([
      'sub-work',
      'ana@work.example',
      1,
    ]);
    expect(connections.saveGrant).not.toHaveBeenCalled();
  });

  it('reconnects an account it already has in place, keeping its colour and making it active', async () => {
    const work = held({
      accountSubject: 'sub-work',
      accountEmail: 'old@work.example',
      colorIndex: 3,
    });
    work.revoke(EARLIER);
    expect(work.updatedAt).toEqual(EARLIER);
    const { connections, connect } = build([held(), work]);

    await expect(connect()).resolves.toBe(work.id);

    expect(connections.saveGrant).toHaveBeenCalledWith(work);
    expect([work.isActive, work.colorIndex, work.accountEmail]).toEqual([
      true,
      3,
      'ana@work.example',
    ]);
    expect(work.updatedAt).toEqual(NOW);
    expect(work.refreshTokenSealed.toString()).toBe('sealed:1//fresh');
    expect(connections.insert).not.toHaveBeenCalled();
  });

  it('keys a row kept before subjects were by its address, instead of adding a copy', async () => {
    const legacy = held({ accountSubject: null, accountEmail: 'Ana@Work.example' });
    const { connections, connect } = build([legacy]);

    await connect();

    expect(connections.saveGrant).toHaveBeenCalledWith(legacy);
    expect(legacy.accountSubject).toBe('sub-work');
    expect(connections.insert).not.toHaveBeenCalled();
  });

  it('refuses a grant with no ID token with CALENDAR_006 and writes nothing', async () => {
    const { connections, connect } = build([], { ...GRANT, account: null });

    const error = await calendarRejectionOf(connect());

    expect(error).toMatchObject({ code: 'CALENDAR_006' });
    expectCalendarError(
      error,
      CalendarGoogleGrantRefusedError,
      CalendarErrors.GOOGLE_GRANT_REFUSED,
      {
        detail: 'Google returned no ID token naming the account',
      },
    );
    expect(connections.insert).not.toHaveBeenCalled();
    expect(connections.saveGrant).not.toHaveBeenCalled();
  });

  it.each([
    ['no refresh token', { ...GRANT, refreshToken: null }, 'Google returned no refresh token'],
    [
      'the calendar permission unticked',
      { ...GRANT, scopes: ['openid', 'email'] },
      'The calendar permission was not granted',
    ],
    ['a code Google refused', new Error('invalid_grant'), 'Google refused the authorization code'],
  ])(
    'refuses a grant with %s with CALENDAR_006 and writes nothing',
    async (_case, grant, detail) => {
      const { connections, connect } = build([], grant);

      const error = await calendarRejectionOf(connect());

      expect(error).toMatchObject({ code: 'CALENDAR_006' });
      expectCalendarError(
        error,
        CalendarGoogleGrantRefusedError,
        CalendarErrors.GOOGLE_GRANT_REFUSED,
        // Kept for the log; a grant refused for what it lacks has none.
        { detail, cause: grant instanceof Error ? grant : undefined },
      );
      expect(connections.insert).not.toHaveBeenCalled();
      expect(connections.saveGrant).not.toHaveBeenCalled();
    },
  );

  it('refuses on a server without Google with CALENDAR_004, before the state is spent', async () => {
    const { states, connect } = build([], GRANT, { configured: false });

    const error = await calendarRejectionOf(connect());

    expect(error).toMatchObject({ code: 'CALENDAR_004' });
    expectCalendarError(
      error,
      CalendarGoogleNotConfiguredError,
      CalendarErrors.GOOGLE_NOT_CONFIGURED,
    );
    expect(states.redeem).not.toHaveBeenCalled();
  });

  it('refuses a sixth account with CALENDAR_011, but still reconnects one of the five', async () => {
    const five = [0, 1, 2, 3, 4].map((colorIndex) =>
      held({ accountSubject: `sub-${colorIndex}`, colorIndex }),
    );
    const sixth = build(five);
    const error = await calendarRejectionOf(sixth.connect());
    expect(error).toMatchObject({ code: 'CALENDAR_011' });
    expectCalendarError(
      error,
      CalendarGoogleAccountLimitReachedError,
      CalendarErrors.GOOGLE_ACCOUNT_LIMIT_REACHED,
    );
    expect(sixth.connections.insert).not.toHaveBeenCalled();

    const again = build(five, {
      ...GRANT,
      account: { subject: 'sub-2', email: 'two@example.com' },
    });
    await expect(again.connect()).resolves.toBe(five[2].id);
  });

  // What breaks this: the last place filled after the accounts were read, and the
  // refusal of the write read as a connection.
  it('refuses with CALENDAR_011 when the last place went meanwhile', async () => {
    const { connections, connect } = build([held()]);
    vi.mocked(connections.insert).mockResolvedValueOnce('limit_reached');

    await expect(connect()).rejects.toMatchObject({ code: 'CALENDAR_011' });
  });

  // What breaks this: two accounts connected at once sharing a colour, or the same
  // one connected twice answering the second with an error.
  it('decides again on the accounts as they are when another connect landed meanwhile', async () => {
    const rows: CalendarConnectionEntity[] = [];
    const landing = (landed: CalendarConnectionEntity) => async () => {
      rows.push(landed);
      return 'taken' as const;
    };
    const { connections, connect } = build(rows);
    vi.mocked(connections.insert).mockImplementationOnce(landing(held({ colorIndex: 0 })));

    await connect();
    expect(vi.mocked(connections.insert).mock.lastCall?.[0].colorIndex).toBe(1);

    const same = held({ accountSubject: 'sub-work', colorIndex: 1 });
    vi.mocked(connections.insert).mockImplementationOnce(landing(same));
    await expect(connect()).resolves.toBe(same.id);
    expect(connections.saveGrant).toHaveBeenCalledExactlyOnceWith(same);
  });
});
