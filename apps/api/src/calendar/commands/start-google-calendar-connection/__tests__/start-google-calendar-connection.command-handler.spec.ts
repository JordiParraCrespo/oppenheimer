import type { AccessScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  calendarRejectionOf,
  expectCalendarError,
  ScriptedStateCache,
} from '../../../__tests__/calendar-errors.spec-support';
import {
  calendarConnectionRepositoryFake,
  calendarProviderFake,
  tokenSealerFake,
} from '../../../__tests__/calendar-ports.spec-support';
import {
  CalendarGoogleAccountLimitReachedError,
  CalendarGoogleNotConfiguredError,
  CalendarGoogleNotConnectedError,
} from '../../../application/calendar-errors.factory';
import { GoogleConnectStateResolver } from '../../../application/google-connect-state.resolver';
import { CalendarErrors } from '../../../domain/calendar.errors';
import { CalendarConnectionEntity } from '../../../domain/calendar-connection.entity';
import { GOOGLE_CALENDAR_SCOPE } from '../../../infrastructure/calendar-provider.port';
import { StartGoogleCalendarConnectionCommand } from '../start-google-calendar-connection.command';
import { StartGoogleCalendarConnectionCommandHandler } from '../start-google-calendar-connection.command-handler';

/**
 * Starting a connection refuses before any state is minted or Google is asked: on a
 * server without Google or a sealing key (`CALENDAR_004`), to reconnect an account the
 * person does not hold (`CALENDAR_007`), and for a sixth account (`CALENDAR_011`).
 * Which accounts count is `calendar-accounts.policy.spec.ts`'s.
 */

const scope: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const held = (colorIndex: number) =>
  CalendarConnectionEntity.connect({
    organizationId: testId('org-acme'),
    userId: testId('user-1'),
    accountEmail: `ana+${colorIndex}@example.com`,
    accountSubject: `sub-${colorIndex}`,
    colorIndex,
    refreshTokenSealed: Buffer.from('sealed'),
    scopes: [GOOGLE_CALENDAR_SCOPE],
  });

function build({
  providerReady = true,
  sealerReady = true,
  rows = [] as CalendarConnectionEntity[],
  cache = new ScriptedStateCache({ stored: true }),
} = {}) {
  const provider = calendarProviderFake({
    isConfigured: () => providerReady,
    authorizationUrl: (state, hint) => `https://accounts.example/?state=${state}&hint=${hint}`,
  });
  const connections = calendarConnectionRepositoryFake({
    findAllOwn: async () => rows,
    findOwnById: async (_scope, id) => {
      const row = rows.find((connection) => connection.id === id);
      return row ? Some(row) : None;
    },
  });
  const handler = new StartGoogleCalendarConnectionCommandHandler(
    provider,
    tokenSealerFake({ isConfigured: () => sealerReady }),
    connections,
    new GoogleConnectStateResolver(cache),
  );
  const start = (connectionId?: string) =>
    handler.execute(new StartGoogleCalendarConnectionCommand({ scope, input: { connectionId } }));
  return { provider, start };
}

describe('StartGoogleCalendarConnectionCommandHandler', () => {
  it('opens Google’s chooser on the address of an account it reconnects', async () => {
    const work = held(1);
    const { start } = build({ rows: [held(0), work] });

    const { url } = await start(work.id);

    expect(url).toContain('hint=ana+1@example.com');
  });

  it.each([
    ['Google', { providerReady: false }],
    ['a sealing key', { sealerReady: false }],
  ])('refuses on a server without %s with CALENDAR_004', async (_case, options) => {
    const { provider, start } = build(options);

    const error = await calendarRejectionOf(start());

    expect(error).toMatchObject({ code: 'CALENDAR_004' });
    expectCalendarError(
      error,
      CalendarGoogleNotConfiguredError,
      CalendarErrors.GOOGLE_NOT_CONFIGURED,
    );
    expect(provider.authorizationUrl).not.toHaveBeenCalled();
  });

  it('refuses to reconnect an account the person does not hold with CALENDAR_007', async () => {
    const { provider, start } = build({ rows: [held(0)] });

    const error = await calendarRejectionOf(start('connection-elsewhere'));

    expect(error).toMatchObject({ code: 'CALENDAR_007' });
    expectCalendarError(
      error,
      CalendarGoogleNotConnectedError,
      CalendarErrors.GOOGLE_NOT_CONNECTED,
    );
    expect(provider.authorizationUrl).not.toHaveBeenCalled();
  });

  it('refuses a sixth account with CALENDAR_011 before a state is minted', async () => {
    // A cache told nothing throws on every call, so a handler that minted first fails here.
    const { provider, start } = build({
      rows: [0, 1, 2, 3, 4].map(held),
      cache: new ScriptedStateCache(),
    });

    const error = await calendarRejectionOf(start());

    expect(error).toMatchObject({ code: 'CALENDAR_011' });
    expectCalendarError(
      error,
      CalendarGoogleAccountLimitReachedError,
      CalendarErrors.GOOGLE_ACCOUNT_LIMIT_REACHED,
    );
    expect(provider.authorizationUrl).not.toHaveBeenCalled();
  });
});
