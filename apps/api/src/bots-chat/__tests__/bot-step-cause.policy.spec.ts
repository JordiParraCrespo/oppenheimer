import { BOT_STEP_CAUSES } from '@oppenheimer/shared/schemas/bot-step-cause';
import en from '@oppenheimer/translations/en/index.json';
import es from '@oppenheimer/translations/es/index.json';
import { describe, expect, it } from 'vitest';
import {
  CAUSE_WORDS,
  causeOf,
  causeOfRecord,
  causeWords,
} from '../domain/messages/bot-step-cause.policy';
import {
  erredBecause,
  failedBecause,
  stepOutcomeOfRecord,
} from '../domain/messages/bot-step-outcome.policy';

const namesIn = (words: string) => (words.match(/{{\w+}}/g) ?? []).sort();

/**
 * Why a call did not do its work, stored as a code with what it names. What
 * breaks this: a code the console has no words for, a Spanish line that drops
 * the host's name, or a value a host wrote that fills the row.
 */
describe('a call’s cause', () => {
  it('is said in English by the console as the API says it', () => {
    expect(en.bots.chat.cause).toEqual(CAUSE_WORDS);
  });

  it.each(BOT_STEP_CAUSES)('is said in Spanish with everything it names: %s', (code) => {
    const words = es.bots.chat.cause[code];
    expect(namesIn(words)).toEqual(namesIn(CAUSE_WORDS[code]));
    // "Error {{error}}" is the same in both.
    if (code !== 'catalogError') expect(words).not.toBe(CAUSE_WORDS[code]);
  });

  it('keeps the words beside the code, the cause behind it among them', () => {
    const cause = causeOf('hostRefused', { host: 'studio', because: causeOf('EXEC_002') });
    expect(failedBecause(cause)).toEqual({
      kind: 'failed',
      reason: 'studio refused: this program is not on the host’s allowlist',
      cause,
    });
  });

  it('says in the stored words that a limit lifts in UTC, and keeps the instant for the client', () => {
    const cause = causeOf('rateLimited', { system: 'Gmail', until: '2026-12-31T14:05:00.000Z' });
    expect(causeWords(cause)).toContain('until 14:05 UTC');
    expect(cause.values.until).toBe('2026-12-31T14:05:00.000Z');
  });

  it('keeps the first line of a value, and no more of it than a row holds', () => {
    const detail = (text: string) =>
      causeOf('hostFailed', { host: 'studio', detail: text }).values.detail;
    expect(detail('x'.repeat(900))).toHaveLength(300);
    expect(detail('no such folder\n at exec.go:41')).toBe('no such folder');
  });

  it('says the day a month’s free calls come back, and keeps the instant', () => {
    const cause = causeOf('freeSearchesUsed', { day: '2027-01-01T08:00:00.000Z' });
    expect(causeWords(cause)).toBe('The month’s free searches are used up until 2027-01-01');
    expect(cause.values.day).toBe('2027-01-01T08:00:00.000Z');
  });

  it('keeps an error’s own first line beside its code', () => {
    expect(
      erredBecause(
        'SESSIONS_010: Host offline.\nMore',
        causeOf('catalogError', { error: 'SESSIONS_010' }),
      ),
    ).toEqual({
      kind: 'failed',
      reason: 'SESSIONS_010: Host offline.',
      cause: { code: 'catalogError', values: { error: 'SESSIONS_010' } },
    });
  });

  it('reads back what was stored, and a step from before the codes as its words', () => {
    const stored = failedBecause(causeOf('exitCode', { exit: '1' }));
    expect(stepOutcomeOfRecord(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
    const refused = causeOf('hostRefused', { host: 'studio', because: causeOf('EXEC_002') });
    expect(causeOfRecord(JSON.parse(JSON.stringify(refused)))).toEqual(refused);
    expect(stepOutcomeOfRecord({ kind: 'failed', reason: 'Exit code 1' })).toEqual({
      kind: 'failed',
      reason: 'Exit code 1',
    });
    expect(causeOfRecord({ code: 'no-such', values: {} })).toBeNull();
  });
});
