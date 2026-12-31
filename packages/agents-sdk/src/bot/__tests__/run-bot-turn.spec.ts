/**
 * The bot turn SDK's own ports, in memory: which model a turn runs on, whose
 * retry policy decides, and what a host's broken port does to the turn. The
 * events a turn reports are `own-bot-engine.spec.ts`'s, which runs through
 * it, and the API's parity spec (`own-loop-bot-engine.adapter.spec.ts`).
 */
import { describe, expect, it } from 'vitest';
import {
  type BotAccount,
  type BotAccountHost,
  type BotEngineEvent,
  ModelError,
  type ModelEvent,
  type ModelProvider,
  runBotTurn,
} from '../../index.js';
import { failureOfKind } from '../turn-failure.js';

const ACCOUNT: BotAccount = { provider: 'glm', apiKey: 'sk-host-key-123456', baseUrl: '' };
const NO_TOKENS = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

/** A model that plays one scripted answer per call, and fails past the last. */
function scripted(...answers: ModelEvent[][]): ModelProvider {
  return {
    id: 'memory',
    wire: 'anthropic-messages',
    capabilities: () => {
      throw new Error('The turn asks no capabilities.');
    },
    async *stream() {
      const answer = answers.shift();
      if (!answer) throw new Error('The model was called past its script.');
      yield* answer;
    },
  };
}

const said = (text: string): ModelEvent[] => [
  {
    type: 'done',
    reason: 'end_turn',
    message: { role: 'assistant', content: [{ type: 'text', text }] },
    usage: NO_TOKENS,
  },
];
const overloaded = (): ModelEvent[] => [
  {
    type: 'done',
    reason: 'error',
    message: { role: 'assistant', content: [] },
    usage: NO_TOKENS,
    error: new ModelError('overloaded', 'memory', `busy, for ${ACCOUNT.apiKey}`),
  },
];

async function play(host: Partial<BotAccountHost>): Promise<BotEngineEvent[]> {
  const events: BotEngineEvent[] = [];
  const turn = { model: 'test-model', systemPrompt: '', history: [], message: 'Hello' };
  const signal = new AbortController().signal;
  for await (const event of runBotTurn(turn, { account: ACCOUNT, tools: [], ...host }, signal)) {
    events.push(event);
  }
  return events;
}

describe('runBotTurn', () => {
  it('runs on the model the host opens for the account', async () => {
    const opened: BotAccount[] = [];
    const events = await play({
      models: {
        open: (account) => {
          opened.push(account);
          return scripted(said('Hi.'));
        },
      },
    });
    // The blank endpoint is none: the provider's own, not a request to ''.
    expect(opened).toEqual([{ provider: 'glm', apiKey: ACCOUNT.apiKey }]);
    expect(events[0]).toEqual({ type: 'text.done', text: 'Hi.' });
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });

  it('asks the host’s policy whether a failed call is sent again', async () => {
    const models = { open: () => scripted(overloaded(), said('Back now.')) };
    const asked: number[] = [];
    const retried = await play({
      models,
      failover: {
        decide: (_error, attempt) => {
          asked.push(attempt);
          return { do: 'retry', afterMs: 0 };
        },
      },
    });
    expect(asked).toEqual([1]);
    expect(retried[0]).toEqual({ type: 'working' });
    expect(retried).toContainEqual({ type: 'text.done', text: 'Back now.' });

    const gaveUp = await play({ models, failover: { decide: () => ({ do: 'give_up' }) } });
    expect(gaveUp.at(-1)).toEqual({
      type: 'done',
      reason: 'failed',
      error: 'busy, for [redacted]',
      failure: 'unavailable',
    });
  });

  // The chat's words, its Retry and the next key all follow from this kind.
  it.each([
    ['rate_limited', false, 'rate_limit'],
    ['rate_limited', true, 'usage_limit'],
    ['overloaded', false, 'unavailable'],
    ['network', false, 'unavailable'],
    ['auth', false, 'credential'],
    ['bad_request', false, 'refused'],
    ['context_too_long', false, 'context'],
  ] as const)('ends a %s error (out of credit: %s) as %s', (kind, outOfCredit, failure) => {
    expect(failureOfKind({ kind, outOfCredit })).toBe(failure);
  });

  // What breaks this: a host that cannot reach the account crashing on a
  // stream that promised never to throw, or reading its key in the reason.
  it('ends as a credential failure when the host cannot open the account', async () => {
    const events = await play({
      models: {
        open: ({ apiKey }) => {
          throw new Error(`No account for ${apiKey}`);
        },
      },
    });
    expect(events).toEqual([
      {
        type: 'done',
        reason: 'failed',
        error: 'No account for [redacted]',
        failure: 'credential',
      },
    ]);
  });
});
