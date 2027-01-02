import { describe, expect, it } from 'vitest';
import { groupSummary, liveLabel, liveWords, MUSINGS, musing } from '../lib/tool-activity';

/**
 * How the chat words a bot's tool calls: plain verbs, never the tools' own
 * names. The regressions this guards: "WebSearch" or "mcp__oppenheimer__x"
 * on screen, a running call drawn as done, and a plan drawn as raw JSON.
 */

describe('liveWords', () => {
  it('says what a running call is doing, by its kind, with what it was pointed at', () => {
    expect(liveWords({ kind: 'search', query: 'bun' })).toEqual({
      key: 'common.chat.tools.live.searchFor',
      values: { query: 'bun' },
    });
    expect(liveWords({ kind: 'search', query: undefined }).key).toBe(
      'common.chat.tools.live.search',
    );
    expect(liveWords({ kind: 'plan' }).key).toBe('common.chat.tools.live.plan');
    expect(liveWords({ kind: 'delegate', tasks: 3 })).toEqual({
      key: 'common.chat.tools.live.agents',
      values: { count: 3 },
    });
    expect(
      liveWords({ kind: 'tool', label: 'Get session', target: 'x', connected: false }),
    ).toEqual({
      key: 'common.chat.tools.live.tool',
      values: { name: 'Get session' },
    });
  });
});

describe('liveLabel', () => {
  const delegate = {
    callId: 'c1',
    name: 'delegate',
    input: { tasks: [{ task: 'a' }, { task: 'b' }] },
    output: null,
    isError: false,
    sessionId: null,
    subagents: null,
    allowedBy: null,
    mailDraft: null,
    visual: null,
    rateLimit: null,
    outcome: null,
  };
  const run = (state: 'running' | 'completed' | 'failed') => ({
    task: 'x',
    state,
    toolCalls: [],
    startedAt: null,
    durationMs: null,
  });

  it('counts a delegate call’s ended children, failures included, once one has ended', () => {
    expect(
      liveLabel({
        queued: false,
        step: delegate,
        subagents: [run('completed'), run('failed'), run('running')],
        writing: false,
        seed: 0,
      }),
    ).toEqual({ key: 'common.chat.tools.live.agentsDone', values: { count: 3, done: 2 } });
  });

  it('says what the call is doing while none has ended, and Waiting before anything while queued', () => {
    const live = { step: delegate, subagents: [run('running')], writing: false, seed: 0 };
    expect(liveLabel({ queued: false, ...live }).key).toBe('common.chat.tools.live.agents');
    expect(liveLabel({ queued: true, ...live }).key).toBe('bots.chat.turn.queued');
    expect(
      liveLabel({ queued: false, step: undefined, subagents: undefined, writing: true, seed: 0 })
        .key,
    ).toBe('bots.chat.turn.writing');
  });

  /** What breaks this: the word changing under the person mid-turn, or every turn saying the same one. */
  it('thinks in one word for the whole turn, picked from when it started', () => {
    const idle = { queued: false, step: undefined, subagents: undefined, writing: false };
    const started = Date.parse('2026-10-30T09:00:00.000Z');
    const word = liveLabel({ ...idle, seed: started }).key;
    expect(word).toMatch(/^bots\.chat\.turn\.musing\./);
    expect(liveLabel({ ...idle, seed: started }).key).toBe(word);
    const words = new Set(MUSINGS.map((_, offset) => musing(started + offset)));
    expect(words.size).toBe(MUSINGS.length);
  });
});

describe('groupSummary', () => {
  const search = { kind: 'search', query: 'x' } as const;
  const tool = {
    kind: 'tool',
    label: 'Read document',
    target: undefined,
    connected: false,
  } as const;

  it('says how many commands ran, and "used tools" for a mix or any other kind', () => {
    const command = { kind: 'command', command: 'ls' } as const;
    const page = { kind: 'page', address: 'bun.sh', url: 'https://bun.sh' } as const;
    expect(groupSummary([command, command])).toBe('common.chat.tools.group.command');
    expect(groupSummary([command, page])).toBe('common.chat.tools.group.tools');
    expect(groupSummary([search, tool])).toBe('common.chat.tools.group.tools');
    expect(groupSummary([tool, tool])).toBe('common.chat.tools.group.tools');
    expect(groupSummary([{ kind: 'plan' }, { kind: 'plan' }])).toBe(
      'common.chat.tools.group.tools',
    );
  });
});
