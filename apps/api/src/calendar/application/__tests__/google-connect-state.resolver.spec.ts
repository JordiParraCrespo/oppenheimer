import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  calendarRejectionOf,
  expectCalendarError,
  ScriptedStateCache,
} from '../../__tests__/calendar-errors.spec-support';
import { CalendarErrors } from '../../domain/calendar.errors';
import { CalendarGoogleStateRejectedError } from '../calendar-errors.factory';
import { GoogleConnectStateResolver } from '../google-connect-state.resolver';

/**
 * The connect state is redeemed once, by the person who started it in the workspace
 * they started it in; every refusal, a mint that could not be stored included, is the
 * same `CALENDAR_005`, so it says nothing about why. Expiry and single use are Redis's
 * (`take`), proven by the cache package.
 */

const mine = { userId: 'user-1', organizationId: 'org-acme' };

describe('GoogleConnectStateResolver', () => {
  it('mints a state it stored, and redeems it for the person and workspace that started it', async () => {
    const minted = await new GoogleConnectStateResolver(
      new ScriptedStateCache({ stored: true }),
    ).mint(testId('user-1'), testId('org-acme'));
    expect(minted.state).toMatch(/^[\w-]{43}$/);

    await expect(
      new GoogleConnectStateResolver(new ScriptedStateCache({ claim: mine })).redeem(
        minted.state,
        testId('user-1'),
        testId('org-acme'),
      ),
    ).resolves.toBeUndefined();
  });

  it('refuses a mint whose state could not be stored with CALENDAR_005', async () => {
    const states = new GoogleConnectStateResolver(new ScriptedStateCache({ stored: false }));

    const error = await calendarRejectionOf(states.mint(testId('user-1'), testId('org-acme')));

    expect(error).toMatchObject({ code: 'CALENDAR_005' });
    expectCalendarError(
      error,
      CalendarGoogleStateRejectedError,
      CalendarErrors.GOOGLE_STATE_REJECTED,
    );
  });

  it.each([
    ['missing, spent or expired', undefined],
    ['someone else’s', { ...mine, userId: 'user-2' }],
    ['another workspace’s', { ...mine, organizationId: 'org-other' }],
  ])('refuses a state that is %s with CALENDAR_005', async (_case, claim) => {
    const states = new GoogleConnectStateResolver(new ScriptedStateCache({ claim }));

    const error = await calendarRejectionOf(
      states.redeem('state-1', testId('user-1'), testId('org-acme')),
    );

    expect(error).toMatchObject({ code: 'CALENDAR_005' });
    expectCalendarError(
      error,
      CalendarGoogleStateRejectedError,
      CalendarErrors.GOOGLE_STATE_REJECTED,
    );
  });
});
