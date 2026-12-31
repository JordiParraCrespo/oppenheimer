import { describe, expect, it } from 'vitest';
import { cloudReportRefusal } from '../domain/session-log-entry.factory';

/**
 * Which of the extension's reports, one a minute, says something the log does
 * not. A wrong answer fills the log, or never starts the clock on "waiting on you".
 */
const SEEN = new Date('2026-12-07T09:00:00Z');
const seen = (
  lastObservedState: 'working' | 'blocked' | 'done' | null,
  observedSince: Date | null = null,
) => ({ state: 'open' as const, lastObservedState, observedSince });

describe('cloudReportRefusal', () => {
  it('takes the first report, and a change of state', () => {
    expect(cloudReportRefusal(seen(null), 'running')).toBeNull();
    expect(cloudReportRefusal(seen('working', SEEN), 'done')).toBeNull();
  });

  it('refuses a repeat, but not the second report of waiting on the person', () => {
    expect(cloudReportRefusal(seen('working'), 'running')).toBe('repeat');
    expect(cloudReportRefusal(seen('blocked'), 'needs-input')).toBeNull();
    expect(cloudReportRefusal(seen('blocked', SEEN), 'needs-input')).toBe('repeat');
  });

  it('refuses any report on a closed session', () => {
    expect(cloudReportRefusal({ ...seen(null), state: 'resolved' }, 'running')).toBe('closed');
  });
});
