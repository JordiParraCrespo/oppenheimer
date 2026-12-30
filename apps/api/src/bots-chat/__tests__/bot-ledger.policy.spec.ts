import { routineSourceKey } from '../domain/follow-ups/bot-routine.policy';
import {
  automationRunIdOf,
  freshInputTokens,
  goalEndingOf,
  hourStartOf,
  type LedgerTurn,
  turnLedgerEntry,
} from '../domain/turns/bot-ledger.policy';

/**
 * What a bot's turn leaves in the ledger. What breaks it: a bot's input
 * counted with its cache reads and writes, so its cost and cache hit rate
 * mean something else than a session's; a failure kept on a turn that did
 * not fail (or none on one that did), splitting its bucket; a routine's run
 * lost because its key was not read; a never-run turn given a time.
 */
describe('bot ledger policy', () => {
  const turn = (over: Partial<LedgerTurn> = {}): LedgerTurn => ({
    id: 'turn-1',
    organizationId: 'org-1',
    botId: 'bot-1',
    origin: 'message',
    status: 'completed',
    failure: null,
    provider: 'anthropic',
    model: 'model-a',
    sourceKey: null,
    startedAt: new Date('2026-12-07T10:59:58.000Z'),
    endedAt: new Date('2026-12-07T11:00:03.500Z'),
    inputTokens: 1_000,
    outputTokens: 50,
    cacheReadTokens: 700,
    cacheWriteTokens: 200,
    ...over,
  });

  it('keeps fresh input: the input less its cache reads and writes, never below zero', () => {
    expect(freshInputTokens(turn())).toBe(100);
    expect(freshInputTokens({ ...turn(), inputTokens: 10 })).toBe(0);
  });

  it('counts a turn in the UTC hour it ended, with the time it ran', () => {
    const entry = turnLedgerEntry(turn(), new Date());
    expect(entry.hourStart.toISOString()).toBe('2026-12-07T11:00:00.000Z');
    expect(entry.activeMs).toBe(5_500);
    expect(entry).toMatchObject({ freshInputTokens: 100, cacheReadTokens: 700, failure: '' });
    expect(hourStartOf(new Date('2026-12-07T11:59:59.999Z')).toISOString()).toBe(
      '2026-12-07T11:00:00.000Z',
    );
  });

  it('keeps a failure only on a failed turn, `other` when it said none', () => {
    expect(
      turnLedgerEntry(turn({ status: 'failed', failure: 'credential' }), new Date()).failure,
    ).toBe('credential');
    expect(turnLedgerEntry(turn({ status: 'failed', failure: null }), new Date()).failure).toBe(
      'other',
    );
    expect(
      turnLedgerEntry(turn({ status: 'cancelled', failure: 'stalled' }), new Date()).failure,
    ).toBe('');
  });

  it('gives a turn cancelled while queued no time', () => {
    const entry = turnLedgerEntry(turn({ status: 'cancelled', startedAt: null }), new Date());
    expect(entry).toMatchObject({ startedAt: null, activeMs: 0 });
  });

  it("reads a routine run's id from its turn's key, and none from any other key", () => {
    const runId = 'b1f5c0de-0000-4000-8000-00000000abcd';
    const key = routineSourceKey('a1f5c0de-0000-4000-8000-000000001234', runId);
    expect(automationRunIdOf(key)).toBe(runId);
    expect(turnLedgerEntry(turn({ sourceKey: key }), new Date()).automationRunId).toBe(runId);
    expect(automationRunIdOf(`goal:${runId}:1`)).toBeNull();
    expect(automationRunIdOf('automation-run:not-a-uuid:also-not')).toBeNull();
    expect(automationRunIdOf(null)).toBeNull();
  });

  it('keeps a goal ended with no line as met: `end_goal` from another turn', () => {
    expect(goalEndingOf(null)).toBe('met');
    expect(goalEndingOf('cleared')).toBe('cleared');
    expect(goalEndingOf('exhausted')).toBe('exhausted');
  });
});
