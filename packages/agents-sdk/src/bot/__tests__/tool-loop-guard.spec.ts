/**
 * The guard that stands in for a step limit, through `runTool` as both
 * engines call it: repeated identical failures and calls that keep
 * answering the same thing stop being run; progress is never refused.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BotEngineTool } from '../bot-turn.types.js';
import { LOOP_GUARD_DATA_KEY, ToolLoopGuard } from '../tool-loop-guard.js';
import { runTool } from '../turn-guard.js';

const KEY = 'sk-test-0123456789';

function tool(answer: () => { content: string; isError?: boolean }): BotEngineTool {
  return {
    name: 'check',
    description: 'Checks',
    inputSchema: { type: 'object' },
    run: async () => answer(),
  };
}

async function callTimes(guard: ToolLoopGuard, target: BotEngineTool, times: number, input = {}) {
  const results = [];
  for (let i = 0; i < times; i++) {
    results.push(
      await runTool(target, input, { signal: new AbortController().signal, apiKey: KEY, guard }),
    );
  }
  return results;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ToolLoopGuard through runTool', () => {
  // What breaks this: a turn with no step limit retrying a call that fails the
  // same way forever, paying a model round trip each time.
  it('stops running a call after it failed the same way 3 times in a row', async () => {
    let runs = 0;
    const failing = tool(() => {
      runs += 1;
      return { content: 'permission denied', isError: true };
    });
    const results = await callTimes(new ToolLoopGuard(), failing, 4);
    expect(runs).toBe(3);
    expect(results[3]).toMatchObject({ isError: true, data: { [LOOP_GUARD_DATA_KEY]: 'refused' } });
    expect(results[3]?.content).toContain('failed 3 times in a row');
  });

  it('runs the call again once its input changes', async () => {
    const guard = new ToolLoopGuard();
    const failing = tool(() => ({ content: 'not found', isError: true }));
    await callTimes(guard, failing, 3, { id: 1 });
    const [other] = await callTimes(guard, failing, 1, { id: 2 });
    expect(other?.data).toBeUndefined();
  });

  // What breaks this: polling something that does not move until the turn
  // runs out of money; and, the other way, refusing a poll whose answer moves.
  it('warns, then refuses, a call that keeps answering the same thing', async () => {
    const same = tool(() => ({ content: 'still running' }));
    const results = await callTimes(new ToolLoopGuard(), same, 11);
    expect(results[3]?.content).toBe('still running');
    expect(results[4]?.content).toContain('<loop-guard>');
    expect(results[10]?.data).toEqual({ [LOOP_GUARD_DATA_KEY]: 'refused' });
  });

  it('never refuses a call whose answer changes', async () => {
    let n = 0;
    const moving = tool(() => ({ content: `progress ${n++}` }));
    const results = await callTimes(new ToolLoopGuard(), moving, 15);
    expect(
      results.every((answer) => !answer.isError && !answer.content.includes('loop-guard')),
    ).toBe(true);
  });

  // A screen tool says the same words after every step; what it shows is
  // the answer. Scrolling a long page with one repeated call must run, and
  // the same call on a screen that never changes is still a loop.
  it('reads what a tool shows as part of its answer', async () => {
    let shot = 0;
    const scrolling: BotEngineTool = {
      ...tool(() => ({ content: 'Done.' })),
      run: async () => ({
        content: 'Done.',
        images: [{ mimeType: 'image/jpeg', data: `screen-${shot++}` }],
      }),
    };
    const moving = await callTimes(new ToolLoopGuard(), scrolling, 12);
    expect(moving.every((result) => !result.isError && result.content === 'Done.')).toBe(true);

    const frozen: BotEngineTool = {
      ...scrolling,
      run: async () => ({
        content: 'Done.',
        images: [{ mimeType: 'image/jpeg', data: 'same-screen' }],
      }),
    };
    const stuck = await callTimes(new ToolLoopGuard(), frozen, 12);
    expect(stuck.at(-1)?.isError).toBe(true);
  });

  it('reads the same input however its keys were ordered', async () => {
    const guard = new ToolLoopGuard();
    const failing = tool(() => ({ content: 'nope', isError: true }));
    await callTimes(guard, failing, 2, { a: 1, b: 2 });
    const [third] = await callTimes(guard, failing, 1, { b: 2, a: 1 });
    expect(third?.content).toBe('nope');
    expect(await guard.refusal('check', { b: 2, a: 1 })).toContain('failed 3 times');
  });

  // What breaks this: Web Crypto answering out of order, so a call is
  // recorded before one beside it was cleared, or an older answer lands last
  // and reads as the latest.
  it('clears calls made side by side before it records any, and records them as they finish', async () => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    let wait = 12;
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (algorithm, data) => {
      wait = Math.max(0, wait - 1);
      await new Promise((resolve) => setTimeout(resolve, wait));
      return digest(algorithm, data);
    });
    const guard = new ToolLoopGuard();
    let runs = 0;
    const failing = tool(() => {
      runs += 1;
      return { content: 'permission denied', isError: true };
    });
    const calls = Array.from({ length: 5 }, () => callTimes(guard, failing, 1));
    await Promise.all(calls);
    expect(runs).toBe(5);
    expect(await guard.refusal('check', {})).toContain('failed 5 times');
  });

  // What breaks this: Stop pressed while the guard hashes, and the tool
  // starting its side effect all the same.
  it('starts no tool once Stop came while the guard was asked', async () => {
    const stop = new AbortController();
    const run = vi.fn(async () => ({ content: 'sent' }));
    const result = runTool(
      { ...tool(() => ({ content: '' })), run },
      {},
      {
        signal: stop.signal,
        apiKey: KEY,
        guard: new ToolLoopGuard(),
      },
    );
    stop.abort();
    expect(await result).toEqual({
      content: 'Not run: the turn was stopped before this call.',
      isError: true,
    });
    expect(run).not.toHaveBeenCalled();
  });

  // What breaks this: a caller of `runTool` that reaches it after Stop, and
  // the tool's side effect happening for a turn that is over.
  it.each([
    ['with a guard', () => new ToolLoopGuard()],
    ['without one', () => undefined],
  ])('starts no tool on a signal already aborted, %s', async (_, guardOf) => {
    const run = vi.fn(async () => ({ content: 'sent' }));
    const guard = guardOf();
    const result = await runTool(
      { ...tool(() => ({ content: '' })), run },
      {},
      { signal: AbortSignal.abort(), apiKey: KEY, ...(guard ? { guard } : {}) },
    );
    expect(result).toEqual({
      content: 'Not run: the turn was stopped before this call.',
      isError: true,
    });
    expect(run).not.toHaveBeenCalled();
  });

  // A page over plain http has no `crypto.subtle`.
  it('decides the same with no Web Crypto', async () => {
    vi.stubGlobal('crypto', {});
    const guard = new ToolLoopGuard();
    const same = await callTimes(
      guard,
      tool(() => ({ content: 'still running' })),
      11,
    );
    expect(same[4]?.content).toContain('<loop-guard>');
    expect(same[10]?.data).toEqual({ [LOOP_GUARD_DATA_KEY]: 'refused' });
  });
});
