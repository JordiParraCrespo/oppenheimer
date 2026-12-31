import { describe, expect, it } from 'vitest';
import type { ChatStart } from '../lib/chat-view';
import { drawnTurns, startTurn } from '../session-chat/lib/start-turn';

/**
 * Which turns a chat draws around its session's start. What breaks this: the
 * first turn drawn as a new element, so what was sent leaves and comes back.
 */

const start: ChatStart = {
  task: { text: 'Fix the empty wallet', files: 0 },
  since: new Date('2026-12-29T09:00:00Z'),
  line: 'Starting Claude Code…',
  note: null,
};
const keys = (...args: Parameters<typeof drawnTurns>) => drawnTurns(...args).map(({ key }) => key);

// What breaks this: files that look lost until the agent writes its first turn.
it('draws a start as the turn it will be: what was sent, with its files, and an agent at work', () => {
  const { since } = start;
  const turn = startTurn({ task: { text: 'Fix it', files: 2 }, since });
  expect(turn.prompt).toMatchObject({ text: 'Fix it', files: 2, at: since });
  expect(turn).toMatchObject({ working: true, startedAt: since, steps: [] });
});

describe('drawnTurns', () => {
  it('draws the start alone until there is a turn, which then keeps its key', () => {
    const [before, ...more] = drawnTurns([], { start, first: 0 });
    expect(more).toEqual([]);
    expect(before.start).toBe(start);
    const [first, second] = drawnTurns(['t1', 't2'], { start, first: 0 });
    expect(first).toEqual({ id: 't1', key: before.key, start: null });
    expect(second).toEqual({ id: 't2', key: 't2', start: null });
  });

  it('keys by their own ids the turns of a chat that no longer draws its first', () => {
    expect(keys(['t5', 't6'], { start, first: 4 })).toEqual(['t5', 't6']);
  });

  it('draws no start for a session already up, or started on no task', () => {
    expect(keys([], { start: null, first: 0 })).toEqual([]);
    expect(keys([], { start: { ...start, task: null }, first: 0 })).toEqual([]);
    expect(keys(['t1'], { start: { ...start, task: null }, first: 0 })).toEqual(['t1']);
  });
});
