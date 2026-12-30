import { botStep } from '@oppenheimer/frontend-consumer/testing';
import { describe, expect, it } from 'vitest';
import {
  groupSummary,
  liveLabel,
  liveOrb,
  liveWords,
  MUSINGS,
  musing,
  readableOutput,
} from '../lib/tool-activity';

describe('readableOutput', () => {
  it('indents JSON and leaves anything else as it came', () => {
    expect(readableOutput('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(readableOutput('PASS 40 tests')).toBe('PASS 40 tests');
    expect(readableOutput('{not json')).toBe('{not json');
  });
});

/**
 * How the chat words a bot's tool calls: plain verbs, never the tools' own
 * names. The regressions this guards: "WebSearch" or "mcp__oppenheimer__x"
 * on screen, a running call drawn as done, and a plan drawn as raw JSON.
 */

describe('liveWords', () => {
  it('says what a running call is doing, by its kind, with what it was pointed at', () => {
    expect(liveWords({ kind: 'search', query: 'bun' })).toEqual({
      key: 'bots.chat.activity.searchingFor',
      values: { query: 'bun' },
    });
    expect(liveWords({ kind: 'search', query: undefined }).key).toBe(
      'bots.chat.activity.searching',
    );
    expect(liveWords({ kind: 'plan' }).key).toBe('bots.chat.activity.planning');
    expect(liveWords({ kind: 'delegate', tasks: 3 })).toEqual({
      key: 'bots.chat.activity.delegating',
      values: { count: 3 },
    });
    expect(liveWords({ kind: 'tool', label: 'Get session', target: 'x' })).toEqual({
      key: 'bots.chat.activity.using',
      values: { name: 'Get session' },
    });
  });
});

describe('liveOrb', () => {
  const step = (name: string, input: Record<string, unknown> = {}) => botStep({ name, input });

  // What breaks this: a read or a search showing the solving orb, or a call
  // that changes something showing the searching globe.
  it('searches while the running call only looks around, and solves otherwise', () => {
    expect(liveOrb(step('get_session'))).toBe('searching');
    expect(liveOrb(step('mcp__github__list_issues'))).toBe('searching');
    expect(liveOrb(step('sessions_start'))).toBe('solving');
    expect(liveOrb(undefined)).toBe('solving');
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
    ).toEqual({ key: 'bots.chat.activity.delegatingDone', values: { count: 3, done: 2 } });
  });

  it('says what the call is doing while none has ended, and Waiting before anything while queued', () => {
    const live = { step: delegate, subagents: [run('running')], writing: false, seed: 0 };
    expect(liveLabel({ queued: false, ...live }).key).toBe('bots.chat.activity.delegating');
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
  const tool = { kind: 'tool', label: 'Read document', target: undefined } as const;

  it('says what a run of searches did, and "used tools" for a mix or any other kind', () => {
    expect(groupSummary([search, search])).toBe('bots.chat.activity.groupSearched');
    expect(groupSummary([search, tool])).toBe('bots.chat.activity.group');
    expect(groupSummary([tool, tool])).toBe('bots.chat.activity.group');
    expect(groupSummary([{ kind: 'plan' }, { kind: 'plan' }])).toBe('bots.chat.activity.group');
  });
});
