import { describe, expect, it } from 'vitest';
import type { ChatStart } from '../lib/chat-view';
import { asSent, drawnTurns, startTurn } from '../session-chat/lib/start-turn';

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

// What breaks this: the card of a task sent with files growing by their paths
// on the host as the agent's first turn takes its place.
it('keeps what was sent as it was, without the paths its files reached the agent by', () => {
  const task = { text: 'Fix it', files: 1 };
  const turn = startTurn({ task, since: start.since });
  const written = (text: string) => ({ ...turn, prompt: turn.prompt && { ...turn.prompt, text } });
  const paths = written('Fix it\n\n/home/me/.oppenheimer/files/notes.pdf');
  expect(asSent(paths, task).prompt).toMatchObject(task);
  const other = written('Something else');
  expect(asSent(other, task)).toBe(other);
  expect(asSent(paths, null)).toBe(paths);
});

describe('drawnTurns', () => {
  it('draws the start alone until there is a turn, which then keeps its key', () => {
    const [before, ...more] = drawnTurns([], { start, first: 0 });
    expect(more).toEqual([]);
    expect(before.start).toBe(start);
    const [first, second] = drawnTurns(['t1', 't2'], { start, first: 0 });
    expect(first).toEqual({ id: 't1', key: before.key, start: null, sent: start.task });
    expect(second).toEqual({ id: 't2', key: 't2', start: null, sent: null });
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
