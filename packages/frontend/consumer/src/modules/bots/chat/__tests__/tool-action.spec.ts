import { describe, expect, it } from 'vitest';
import { botMessage, botStep } from '../../../../testing';
import { runningStep, sessionToOpen, sharedKind, toolAction } from '../tool-action';

const call = (name: string, input: Record<string, unknown> = {}) => ({ name, input });

describe('sessionToOpen', () => {
  // What breaks this: a second way into a session beside the line that names
  // it, or none on the line of the call that started or showed it.
  it.each([
    ['sessions_start', 's-1'],
    ['show_session', 's-1'],
    ['send_to_session', null],
    ['answer_session', null],
    ['type_in_terminal', null],
    ['wait_for_session', null],
  ])('%s opens %s from its own line', (tool, opens) => {
    expect(sessionToOpen(tool, 's-1')).toBe(opens);
  });
});

describe('toolAction', () => {
  // What breaks this: another system's id asked of our API as if it were a session.
  it('takes a session_id for one of our sessions only on a call of ours', () => {
    const input = { session_id: 's-1' };
    expect(toolAction(call('get_session', input))).toMatchObject({ sessionId: 's-1' });
    expect(toolAction(call('mcp__browser__open', input))).not.toHaveProperty('sessionId');
  });

  it('reads a web search with its query, from either engine', () => {
    expect(toolAction(call('WebSearch', { query: ' bun vs node ' }))).toEqual({
      kind: 'search',
      query: 'bun vs node',
    });
    expect(toolAction(call('web_search', {}))).toEqual({ kind: 'search', query: undefined });
  });

  it('reads a command as it would be typed, whole, under either name the tool has had', () => {
    const argv = ['pnpm', 'test', '--grep', 'sign in', 'x'.repeat(100)];
    const command = `pnpm test --grep 'sign in' ${'x'.repeat(100)}`;
    for (const name of ['mcp__oppenheimer__hosts_run', 'run_command']) {
      expect(toolAction(call(name, { host: 'build-02', cwd: '/srv', argv }))).toEqual({
        kind: 'command',
        command,
      });
    }
    expect(toolAction(call('hosts_run', { host: 'build-02' })).kind).toBe('command');
  });

  it('reads a page by its address, without what says nothing of where it is', () => {
    expect(toolAction(call('web_fetch', { url: 'https://www.bun.sh/docs/' }))).toEqual({
      kind: 'page',
      address: 'bun.sh/docs',
      url: 'https://www.bun.sh/docs/',
    });
  });

  it('reads the to-do list as the plan, and any other tool by its name in words', () => {
    expect(toolAction(call('TodoWrite', { todos: [] }))).toEqual({ kind: 'plan' });
    expect(toolAction(call('delegate', { tasks: [{ task: 'a' }, { task: 'b' }] }))).toEqual({
      kind: 'delegate',
      tasks: 2,
    });
    expect(toolAction(call('mcp__oppenheimer__read_document', { name: 'notes.md' }))).toEqual({
      kind: 'tool',
      label: 'Read document',
      target: 'notes.md',
      connected: false,
    });
    expect(toolAction(call('mcp__linear__get_issue', { id: 'WEB-214' }))).toEqual({
      kind: 'tool',
      label: 'Get issue',
      target: 'WEB-214',
      connected: true,
    });
  });
});

describe('runningStep', () => {
  const activity = (outputs: (string | null)[]) =>
    botMessage({
      role: 'activity',
      steps: outputs.map((output, index) => botStep({ callId: String(index), output })),
    });

  it('is the last call with no output yet, across the turn’s runs, and nothing once all answered', () => {
    const running = runningStep([activity(['ok']), activity(['ok', null])]);
    expect(running?.callId).toBe('1');
    expect(runningStep([activity(['ok', ''])])).toBeUndefined();
    expect(runningStep([botMessage({ role: 'assistant' })])).toBeUndefined();
  });
});

describe('sharedKind', () => {
  it('names the kind a run shares, and nothing for a mix, so a mixed group takes the tool glyph', () => {
    const search = { kind: 'search', query: 'x' } as const;
    expect(sharedKind([search, search])).toBe('search');
    expect(sharedKind([search, { kind: 'plan' }])).toBeUndefined();
  });
});
