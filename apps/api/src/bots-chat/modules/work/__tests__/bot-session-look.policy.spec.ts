/**
 * The looks at a task a bot handed off: what counts as the session moving,
 * the backoff between looks, and the quiet clock. How a look becomes a wake
 * (or none) is `checkFor`'s table, in `bot-subscription.policy.spec.ts`; the
 * job that carries the looks is `check-stalled-session.command-handler.spec.ts`.
 */
import { Duration } from '@oppenheimer/backend-core';
import {
  activityMarkOf,
  BOT_LOOK_GAPS_MS,
  lookStateOf,
  nextLookOf,
  readLook,
  type SessionActivity,
} from '../domain/sessions/bot-session-look.policy';

describe('the looks at a running task', () => {
  const session = (overrides: Partial<SessionActivity> = {}): SessionActivity => ({
    stateSeq: 3,
    lastActivitySeq: 12,
    lastObservedState: 'working',
    agentReport: { doing: 'Signing the downloads' },
    latestTurn: { seq: 1, state: 'in_progress' },
    ...overrides,
  });
  const minutes = (ms: number) => Duration.milliseconds(ms).toMinutes();

  // What breaks this: a heartbeat of the same state read as news, so every
  // check spends a turn; or a real change read as nothing.
  it('sees a session move by its state, its agent’s activity or report, never a heartbeat', () => {
    const mark = activityMarkOf(session());
    expect(activityMarkOf(session())).toBe(mark);
    for (const moved of [
      { stateSeq: 4 },
      { lastActivitySeq: 13 },
      { lastObservedState: 'idle' },
      { agentReport: { doing: 'Uploading' } },
      { latestTurn: { seq: 1, state: 'requires_action' } },
    ]) {
      expect(activityMarkOf(session(moved))).not.toBe(mark);
    }
  });

  // What breaks this: looks at a fixed interval whatever happens (#1342).
  it('backs off 10, 20, 40, then 60 minutes while nothing moves, and starts over when it does', () => {
    expect(BOT_LOOK_GAPS_MS.map(minutes)).toEqual([10, 20, 40, 60]);
    const quiet = activityMarkOf(session());
    let look = { seen: quiet, since: 0, step: -1, handedOffAt: 0 };
    const gaps: number[] = [];
    for (let at = 1; at <= 5; at += 1) {
      const next = nextLookOf(look, quiet, at);
      gaps.push(minutes(next.delayMs));
      look = next.look;
    }
    expect(gaps).toEqual([10, 20, 40, 60, 60]);
    expect(look.since).toBe(0);
    const moved = nextLookOf(look, activityMarkOf(session({ stateSeq: 9 })), 99);
    expect(minutes(moved.delayMs)).toBe(10);
    expect(moved.look).toMatchObject({ since: 99, step: 0, handedOffAt: 0 });
  });

  it('reads how long the session has been quiet, and a check with no looks yet as moved', () => {
    const look = { seen: 'a', since: 1_000, step: 2, handedOffAt: 0 };
    expect(readLook(look, 'a', 61_000)).toEqual({ mark: 'a', changed: false, quietMs: 60_000 });
    expect(readLook(look, 'b', 61_000)).toEqual({ mark: 'b', changed: true, quietMs: 0 });
    expect(readLook(null, 'a', 61_000)).toEqual({ mark: 'a', changed: true, quietMs: 0 });
  });
});

describe('lookStateOf', () => {
  const look = { seen: 'a', since: 1_000, step: 2, handedOffAt: 0 };

  it('reads the looks a job carries, and nothing else it carries', () => {
    expect(lookStateOf({ ...look, extra: true })).toEqual(look);
  });

  // What breaks this: a job of an earlier build waking the bot at `NaN`.
  it.each([
    ['no looks', undefined],
    ['null', null],
    ['no mark', { ...look, seen: 7 }],
    ['a time that is no number', { ...look, since: '1000' }],
    ['a missing step', { ...look, step: undefined }],
  ])('reads %s as none', (_what, value) => {
    expect(lookStateOf(value)).toBeNull();
  });
});
