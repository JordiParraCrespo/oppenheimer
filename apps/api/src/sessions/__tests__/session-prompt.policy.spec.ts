import { Duration, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import {
  CLOUD_UNCONFIRMED_HOLD_SECONDS,
  cloudPromptRefusal,
  PROMPT_SETTLE_SECONDS,
  PROMPT_SUBMIT_GAP_MS,
  promptRefusal,
  promptTyping,
  terminalPromptRefusal,
} from '../domain/terminal/session-prompt.policy';

/**
 * When a bot's follow-up prompt may be typed: only into an open session whose
 * agent is at its prompt, and not while another prompt it has not taken yet
 * is waiting, unless that one has sat unclaimed past the settle window. The
 * claim under the row lock is the command handler's spec.
 */
const NOW = new Date('2026-10-27T10:00:00Z');
const secondsAgo = (seconds: number) =>
  Time.fromDate(NOW).subtract(Duration.seconds(seconds)).toDate();
const open = (lastObservedState: 'idle' | 'working' | 'blocked' | null, quietFor = 5) => ({
  state: 'open' as const,
  lastObservedState,
  lastEventAt: secondsAgo(quietFor),
});
const queuedFollowUp = { origin: 'follow_up' as const, state: 'queued' as const };

describe('promptRefusal', () => {
  it('lets an agent at its prompt, or one that never reports, take a prompt', () => {
    expect(promptRefusal(open('idle'), null, NOW)).toBeNull();
    expect(promptRefusal(open(null), null, NOW)).toBeNull();
  });

  it('refuses a session that is not running, and an agent at work or blocked', () => {
    expect(promptRefusal({ ...open('idle'), state: 'starting' }, null, NOW)).toContain('starting');
    expect(promptRefusal(open('working'), null, NOW)).toContain('working');
    expect(promptRefusal(open('blocked'), null, NOW)).toContain('question');
  });

  it('holds a second prompt while the first waits to be taken, until the settle window passes', () => {
    expect(promptRefusal(open('idle', 5), queuedFollowUp, NOW)).toContain('just sent');
    expect(promptRefusal(open('idle', PROMPT_SETTLE_SECONDS), queuedFollowUp, NOW)).toBeNull();
  });

  it('does not count a person’s own task waiting to start as a prompt in flight', () => {
    expect(promptRefusal(open('idle'), { origin: 'person', state: 'queued' }, NOW)).toBeNull();
  });
});

describe('terminalPromptRefusal', () => {
  it('refuses a stopped session, whose agent is gone though it still reads open and at its prompt', () => {
    const stopped = { ...open('idle'), stoppedAt: NOW };
    expect(terminalPromptRefusal(stopped, null, NOW)).toContain('stopped');
  });

  it('asks the common rule of a session nobody stopped', () => {
    expect(terminalPromptRefusal({ ...open('idle'), stoppedAt: null }, null, NOW)).toBeNull();
    expect(terminalPromptRefusal({ ...open('working'), stoppedAt: null }, null, NOW)).toContain(
      'working',
    );
  });
});

describe('cloudPromptRefusal', () => {
  const now = new Date('2026-11-05T12:00:00.000Z');
  const ago = (seconds: number) => Time.fromDate(now).subtract(Duration.seconds(seconds)).toDate();
  const fold = (lastEventAt: Date) => ({
    state: 'open' as const,
    lastObservedState: 'done' as const,
    lastEventAt,
  });
  const unconfirmed = { origin: 'follow_up' as const, state: 'queued' as const };

  it('waits while the agent is on a run', () => {
    expect(cloudPromptRefusal({ isActive: true }, fold(ago(600)), null, now)).toMatch(
      /still on its last run/,
    );
  });

  // The regression: a follow-up whose vendor call timed out (it may be running
  // at the vendor) sent again a minute later, running the instruction twice on
  // the launcher's key.
  it('holds off the next follow-up while an earlier one is unconfirmed, then lets it through', () => {
    const run = { isActive: false };
    expect(cloudPromptRefusal(run, fold(ago(5 * 60)), unconfirmed, now)).toMatch(/not confirmed/);
    expect(
      cloudPromptRefusal(run, fold(ago(CLOUD_UNCONFIRMED_HOLD_SECONDS + 1)), unconfirmed, now),
    ).toBeNull();
    expect(
      cloudPromptRefusal(run, fold(ago(5)), { origin: 'follow_up', state: 'completed' }, now),
    ).toBeNull();
  });
});

// What breaks this: a bot's follow-up typed after the prompt ZCode recalled
// into its input (an Up arrow on an empty prompt), and sent joined to it.
describe('promptTyping', () => {
  it("empties ZCode's prompt before the words and spaces the writes by its wait, and types the words alone for an agent that needs neither", () => {
    expect(promptTyping('run the tests', 'zcode')).toEqual({
      keys: ['\u0015', 'run the tests', '\r'],
      gapMs: 100,
    });
    expect(promptTyping('run the tests', 'opencode')).toEqual({
      keys: ['run the tests', '\r'],
      gapMs: PROMPT_SUBMIT_GAP_MS,
    });
    expect(promptTyping('two\nlines', 'opencode').keys).toEqual([
      '\u001b[200~two\nlines\u001b[201~',
      '\r',
    ]);
  });

  // What breaks this: a one-line follow-up or wake left unsent in agy, which
  // takes an Enter within 10 ms of typed keys for a newline in a paste.
  it('types one line to Antigravity as a paste, ended where the words end', () => {
    expect(promptTyping('run the tests', 'antigravity').keys).toEqual([
      '\u001b[200~run the tests\u001b[201~',
      '\r',
    ]);
    expect(promptTyping('a\u001b[201~b', 'antigravity').keys[0]).toBe('\u001b[200~ab\u001b[201~');
  });

  // What breaks this: a long one-line follow-up left in Claude Code's prompt,
  // which takes the words and an Enter that arrive together for one paste; or sent
  // joined to the message Claude Code took back when it was stopped.
  it('empties Claude Code’s prompt, then types one line as a paste', () => {
    expect(promptTyping('run the tests', 'claude-code').keys).toEqual([
      '\u0015'.repeat(32),
      '\u001b[200~run the tests\u001b[201~',
      '\r',
    ]);
  });

  // What breaks this: a one-line message left unsent in Codex, which takes an
  // Enter within 120 ms of a burst of typed keys for a newline in a paste.
  it('types one line to Codex as a paste', () => {
    expect(promptTyping('run the tests', 'codex').keys).toEqual([
      '\u001b[200~run the tests\u001b[201~',
      '\r',
    ]);
  });
});
