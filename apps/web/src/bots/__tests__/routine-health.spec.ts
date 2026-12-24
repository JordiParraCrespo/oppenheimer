// @vitest-environment node
import type { BotRoutineRun, GmailWatch } from '@oppenheimer/frontend-consumer';
import { GmailConnectionEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import {
  gmailWatchLine,
  routineRunLine,
} from '../screens/bot-routines/bot-routines-list/bot-routine-row/lib/routine-health';

/**
 * What a routine's card says of its runs and of the Gmail account it waits on,
 * each apart from the other. What breaks it: a quiet run drawn
 * like a reply, a refused Inbox notice drawn as sent, a skip without its
 * reason, or a disconnected, failing, reset or removed account drawn as fine.
 */
const t = ((key: string, values?: Record<string, string>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as TFunction;

const run = (over: Partial<BotRoutineRun>): BotRoutineRun => ({
  id: 'run-1',
  status: 'completed',
  skipReason: null,
  report: null,
  notice: null,
  createdAt: new Date('2026-11-29T09:00:00Z'),
  ...over,
});

describe('routineRunLine', () => {
  it('says a quiet run ran and had nothing to tell, with no notice', () => {
    expect(routineRunLine(run({ report: 'quiet' }), t)).toEqual({
      state: 'completed',
      text: 'bots.settings.routines.outcome.quiet',
      notice: null,
    });
  });

  it('says a quiet run that sent a notice notified you, not that it had nothing to tell', () => {
    expect(routineRunLine(run({ report: 'quiet', notice: 'sent' }), t)).toEqual({
      state: 'completed',
      text: 'bots.settings.routines.outcome.notified',
      notice: null,
    });
  });

  it('says a refused notice was not delivered, and turns the run red', () => {
    expect(routineRunLine(run({ report: 'replied', notice: 'failed' }), t)).toEqual({
      state: 'failed',
      text: 'bots.settings.routines.outcome.replied',
      notice: 'bots.settings.routines.notice.failed',
    });
  });

  it('says why a run was skipped, apart from a quiet run', () => {
    expect(
      routineRunLine(run({ status: 'skipped', skipReason: 'workspace_rate_limited' }), t),
    ).toEqual({
      state: 'idle',
      text: 'automations.skipReason.workspace_rate_limited',
      notice: null,
    });
  });

  it('draws a live run as live and an expired one as failed', () => {
    expect(routineRunLine(run({ status: 'running' }), t).state).toBe('running');
    expect(routineRunLine(run({ status: 'expired' }), t).state).toBe('failed');
  });
});

const NOW_CHECK = new Date('2026-11-29T09:00:00Z');
const connection = (watch: Partial<GmailWatch>, status: 'active' | 'revoked' = 'active') =>
  new GmailConnectionEntity('gmail-1', 'ana@gmail.test', 'Work', status, '2026-11-01T00:00:00Z', {
    state: 'ok',
    checkedAt: null,
    failedAt: null,
    failure: null,
    historyResetAt: null,
    ...watch,
  });
const moment = (at: Date) => at.toISOString();

describe('gmailWatchLine', () => {
  it('says when a healthy account was last checked', () => {
    expect(gmailWatchLine(connection({ checkedAt: NOW_CHECK }), moment, t)).toMatchObject({
      state: 'passing',
      account: 'Work',
      text: expect.stringContaining('health.ok'),
    });
  });

  it('never draws a disconnected or failing account as fine', () => {
    expect(gmailWatchLine(connection({ state: 'disconnected' }, 'revoked'), moment, t).state).toBe(
      'blocked',
    );
    const failing = gmailWatchLine(
      connection({ state: 'failing', failedAt: NOW_CHECK, failure: 'rate_limited' }),
      moment,
      t,
    );
    expect(failing).toMatchObject({ state: 'blocked' });
    expect(failing.text).toContain('health.failing.rate_limited');
  });

  it('says a reset history and when it happened', () => {
    const line = gmailWatchLine(
      connection({ state: 'history_reset', checkedAt: NOW_CHECK, historyResetAt: NOW_CHECK }),
      moment,
      t,
    );
    expect(line.state).toBe('waiting');
    expect(line.text).toContain('health.historyReset');
  });

  it('says an account no longer connected is missing, not quiet', () => {
    expect(gmailWatchLine(undefined, moment, t)).toEqual({
      state: 'blocked',
      account: null,
      text: 'bots.settings.routines.health.missing',
    });
  });
});
