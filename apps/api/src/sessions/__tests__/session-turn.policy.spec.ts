import { describe, expect, it } from 'vitest';
import { SessionTurnMapper } from '../database/session-turn.mapper';
import { SessionTurnOrmEntity } from '../database/session-turn.orm-entity';
import { SESSION_EVENT_KINDS, type SessionLogEntry } from '../domain/session-state.policy';
import {
  foldTurnEvent,
  isLiveTurn,
  type SessionTurnFold,
  sameTurn,
  storedSessionOriginOf,
  storedTurnDriveOf,
  storedTurnOriginOf,
  storedTurnStateOf,
  TURN_EVENT_KINDS,
} from '../domain/transcript/session-turn.policy';

let seq = 0;
function entry(kind: string, payload: unknown = {}, at = new Date()): SessionLogEntry {
  seq += 1;
  return { seq, kind, payload, occurredAt: at };
}

function replay(events: SessionLogEntry[], origin: 'person' | 'automation' = 'automation') {
  return events.reduce<SessionTurnFold | null>(
    (turn, event) => foldTurnEvent(turn, event, origin, true),
    null,
  );
}

const prompt = entry(SESSION_EVENT_KINDS.PROMPT_FIRST, { text: 'Audit the manifests' });
const started = entry(SESSION_EVENT_KINDS.STARTED, {});
const observed = (state: string) => entry(SESSION_EVENT_KINDS.AGENT_OBSERVED, { state });

describe('the turn fold (interactive)', () => {
  it('opens turn one on the first prompt, with the session’s origin', () => {
    const turn = replay([prompt]);
    expect(turn).toMatchObject({ seq: 1, origin: 'automation', state: 'queued' });
    expect(turn?.prompt).toBe('Audit the manifests');
  });

  it('has no turn for a session with no prompt', () => {
    expect(replay([started, observed('working')])).toBeNull();
  });

  it('runs, waits on a person, and completes when the agent goes idle after working', () => {
    const running = replay([prompt, started, observed('working')]);
    expect(running).toMatchObject({ state: 'in_progress', observedWorking: true });
    expect(isLiveTurn(running)).toBe(true);

    const waiting = foldTurnEvent(running, observed('blocked'), 'automation', true);
    expect(waiting?.state).toBe('requires_action');

    const done = foldTurnEvent(
      foldTurnEvent(waiting, observed('working'), 'automation', true),
      observed('idle'),
      'automation',
      true,
    );
    expect(done?.state).toBe('completed');
    expect(done?.endedAt).toBeInstanceOf(Date);
    expect(isLiveTurn(done)).toBe(false);
  });

  // A first block woke the bots that follow the session, for a screen seen in
  // passing that the sidebar never showed.
  it('waits on a person only once the block is confirmed', () => {
    const running = replay([prompt, started]);
    const seen = foldTurnEvent(running, observed('blocked'), 'automation', false);
    expect(seen).toMatchObject({ state: 'in_progress', observedWorking: true });
    const confirmed = foldTurnEvent(seen, observed('blocked'), 'automation', true);
    expect(confirmed?.state).toBe('requires_action');
    expect(foldTurnEvent(confirmed, observed('blocked'), 'automation', false)).toBe(confirmed);
  });

  it('does not call an agent that never worked finished just because it is idle', () => {
    const turn = replay([prompt, started, observed('idle')]);
    expect(turn?.state).toBe('in_progress');
  });

  it('takes the manifest’s own done as finished even with no working seen', () => {
    expect(replay([prompt, started, observed('done')])?.state).toBe('completed');
  });

  it('fails with the session, keeping its detail', () => {
    const turn = replay([
      prompt,
      entry(SESSION_EVENT_KINDS.FAILED, { detail: 'clone refused', code: 'RUNNER_012' }),
    ]);
    expect(turn).toMatchObject({ state: 'failed', failureDetail: 'clone refused' });
  });

  it('queues the first task again as the next turn when a failed start is retried', () => {
    const turn = replay([
      prompt,
      entry(SESSION_EVENT_KINDS.FAILED, { detail: 'not signed in', code: 'SESS_019' }),
      entry(SESSION_EVENT_KINDS.RETRY_REQUESTED),
    ]);
    expect(turn).toMatchObject({ seq: 2, state: 'queued', failureDetail: null });
    expect(turn?.prompt).toBe(replay([prompt])?.prompt);
  });

  it('is cancelled when the session is stopped under it, and a finished turn is left alone', () => {
    expect(replay([prompt, started, entry(SESSION_EVENT_KINDS.STOPPED)])?.state).toBe('cancelled');
    const done = replay([prompt, started, observed('done'), entry(SESSION_EVENT_KINDS.STOPPED)]);
    expect(done?.state).toBe('completed');
  });

  it('runs a restart of a finished turn as the next turn, by a person', () => {
    const turn = replay([prompt, started, observed('done'), entry(SESSION_EVENT_KINDS.RESTARTED)]);
    expect(turn).toMatchObject({ seq: 2, origin: 'person', state: 'in_progress' });
    expect(turn?.prompt).toBe('Audit the manifests');
  });
});

describe('the turn fold (a bot’s follow-up prompt)', () => {
  const finished = () => replay([prompt, started, observed('working'), observed('idle')]);
  const sent = entry(SESSION_EVENT_KINDS.PROMPT_SENT, {
    text: 'Now run the tests',
    sender: { kind: 'bot', botId: 'bot-1', turnId: 'turn-1' },
  });

  it('opens the next turn as a follow-up, which the screen then runs and finishes', () => {
    const next = foldTurnEvent(finished(), sent, 'automation', true);
    expect(next).toMatchObject({
      seq: 2,
      origin: 'follow_up',
      drive: 'interactive',
      state: 'queued',
      prompt: 'Now run the tests',
    });
    const done = [observed('working'), observed('idle')].reduce(
      (turn, event) => foldTurnEvent(turn, event, 'automation', true),
      next,
    );
    expect(done?.state).toBe('completed');
  });

  it('joins a turn still live rather than leaving it open for ever', () => {
    const live = replay([prompt, started, observed('working')]);
    expect(foldTurnEvent(live, sent, 'automation', true)).toBe(live);
  });

  it('cancels the turn a prompt opened when its keys never reached the host', () => {
    const next = foldTurnEvent(finished(), sent, 'automation', true);
    const undelivered = foldTurnEvent(
      next,
      entry(SESSION_EVENT_KINDS.PROMPT_UNDELIVERED, { id: 'command-1' }),
      'automation',
      true,
    );
    expect(undelivered).toMatchObject({ seq: 2, state: 'cancelled' });
  });
});

describe('the turn fold (headless)', () => {
  it('ends on the wrapper’s exit code, whatever the screen said', () => {
    const turn = replay([
      prompt,
      started,
      entry(TURN_EVENT_KINDS.STARTED, { agentSessionId: 'c0ffee' }),
      observed('done'),
      entry(TURN_EVENT_KINDS.ENDED, { exitCode: 1, result: 'tests failed', costUsd: 0.42 }),
    ]);
    expect(turn).toMatchObject({
      drive: 'headless',
      state: 'failed',
      exitCode: 1,
      agentSessionId: 'c0ffee',
      result: 'tests failed',
      costUsd: '0.42',
    });
  });

  it('keeps the model and token usage the agent reported, for Stats', () => {
    const turn = replay([
      prompt,
      entry(TURN_EVENT_KINDS.ENDED, {
        exitCode: 0,
        costUsd: 0.18,
        model: 'claude-sonnet-4-5-20250929',
        inputTokens: 941,
        outputTokens: 2250,
        cacheReadTokens: 123456,
        cacheWriteTokens: 9876,
      }),
    ]);
    expect(turn).toMatchObject({
      model: 'claude-sonnet-4-5-20250929',
      inputTokens: 941,
      outputTokens: 2250,
      cacheReadTokens: 123456,
      cacheWriteTokens: 9876,
    });
  });

  // What breaks this: a limit compared with the cost as sent, not as it is
  // stored, which lets a cost through that rounds up to one too many digits.
  it.each([
    [999_999.9999994, '999999.9999994'],
    [999_999.9999995, null],
    [999_999.9999999, null],
    [1_000_000, null],
    [1e21, null],
  ])(
    'ends the turn on a reported cost of %d, kept only when its column holds it',
    (costUsd, kept) => {
      const turn = replay([prompt, entry(TURN_EVENT_KINDS.ENDED, { exitCode: 0, costUsd })]);
      expect(turn).toMatchObject({ state: 'completed', costUsd: kept });
    },
  );

  // Regression: '0.420000' beside '0.42' is a turn that changed, so a session
  // whose log is read again writes the row it already has.
  it('finds a turn whose cost was read back from its row the same as the one its log folds to', () => {
    const turn = replay([prompt, entry(TURN_EVENT_KINDS.ENDED, { exitCode: 0, costUsd: 0.42 })]);
    const row = Object.assign(new SessionTurnOrmEntity(), { costUsd: '0.420000' });
    const { costUsd } = SessionTurnMapper.toDomain(row);
    expect(sameTurn(turn && { ...turn, costUsd }, turn)).toBe(true);
  });

  it('reads usage an older runner never sent as not measured, never as zero', () => {
    const turn = replay([prompt, entry(TURN_EVENT_KINDS.ENDED, { exitCode: 0, costUsd: 0.1 })]);
    expect(turn).toMatchObject({
      model: null,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheWriteTokens: null,
    });
  });

  it('drops a model id the column cannot hold and a count that is not one', () => {
    const turn = replay([
      prompt,
      entry(TURN_EVENT_KINDS.ENDED, {
        exitCode: 0,
        model: 'm'.repeat(65),
        inputTokens: -3,
        outputTokens: 1.5,
        cacheReadTokens: '12',
      }),
    ]);
    expect(turn).toMatchObject({
      model: null,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
    });
  });

  it('completes on exit code zero', () => {
    const turn = replay([prompt, entry(TURN_EVENT_KINDS.ENDED, { exitCode: 0 })]);
    expect(turn?.state).toBe('completed');
  });

  it('opens the next turn on a follow-up', () => {
    const first = replay([prompt, entry(TURN_EVENT_KINDS.ENDED, { exitCode: 0 })]);
    const next = foldTurnEvent(
      first,
      entry(TURN_EVENT_KINDS.REQUESTED, { prompt: 'Now open the PR' }),
      'automation',
      true,
    );
    expect(next).toMatchObject({ seq: 2, origin: 'follow_up', state: 'queued', drive: 'headless' });
  });
});

// A row a newer release wrote: read as the safest member, so one odd word
// never fails a fold, nor shows a turn as ended that is not.
describe('the stored words of a turn', () => {
  it.each([
    ['a session’s origin', storedSessionOriginOf, 'automation', 'person'],
    ['a turn’s origin', storedTurnOriginOf, 'automation', 'person'],
    ['how a turn is driven', storedTurnDriveOf, 'headless', 'interactive'],
    ['a turn’s state', storedTurnStateOf, 'failed', 'queued'],
  ] as const)(
    'read %s as itself, and one this build does not know as the safest',
    (_what, read, known, safest) => {
      expect(read(known)).toBe(known);
      expect(read('from-the-future')).toBe(safest);
      expect(read(safest)).toBe(safest);
    },
  );
});
