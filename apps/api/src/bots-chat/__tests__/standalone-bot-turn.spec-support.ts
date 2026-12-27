/**
 * A host of the bot turn SDK with no API around it: Node runs this file as a
 * process of its own, its model an in-memory transport, its tools closures,
 * its storage an array. `own-loop-bot-engine.adapter.spec.ts` hands it the
 * scenarios on stdin and reads back each turn's events and the files the
 * process loaded. Only types that Node can strip, so it runs unbuilt.
 */
import { createRequire } from 'node:module';
import { json } from 'node:stream/consumers';
import {
  type BotAccount,
  type BotEngineEvent,
  type BotEngineTool,
  type BotEngineToolResult,
  type BotSteer,
  type BotTurnInput,
  createModelProvider,
  runBotTurn,
  type Transport,
} from '@oppenheimer/backend-agents/sdk';

/** What the provider answers one request with. */
export interface Reply {
  status?: number;
  headers?: Record<string, string>;
  /** The error body, for a status that is not 200. */
  error?: unknown;
  /** The answer's server events. */
  events?: { type: string }[];
  /** Leave the stream open after `events`, as a model still writing does. */
  hold?: boolean;
}

/** One turn as data, so any host can play it. */
export interface Scenario {
  turn: BotTurnInput;
  account: BotAccount;
  tools: (Omit<BotEngineTool, 'run'> & { result?: BotEngineToolResult; throws?: string })[];
  steers?: BotSteer[][];
  replies: Reply[];
  /** The person presses Stop as this event arrives. */
  stopOn?: BotEngineEvent['type'];
}

export interface StandaloneRun {
  turns: Record<string, BotEngineEvent[]>;
  /** Every CommonJS file the process loaded beside its own, as the workspace's packages are. */
  loaded: string[];
}

/** The headers a reply goes out with, whichever way it travels. */
export function headersOf(reply: Reply): Record<string, string> {
  const type = reply.events ? 'text/event-stream' : 'application/json';
  return { 'content-type': type, ...reply.headers };
}

function inMemoryTransport(replies: readonly Reply[]): Transport {
  const queue = [...replies];
  return {
    kind: 'http',
    async send(_request, signal) {
      const reply = queue.shift();
      if (!reply) throw new Error('The scenario has no reply left for this request.');
      const headers = headersOf(reply);
      return {
        status: reply.status ?? 200,
        header: (name) => headers[name.toLowerCase()] ?? null,
        text: async () => JSON.stringify(reply.error),
        async *events() {
          for (const event of reply.events ?? []) {
            yield { event: event.type, data: JSON.stringify(event) };
          }
          if (reply.hold) {
            await new Promise((_, reject) =>
              signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
            );
          }
        },
      };
    },
  };
}

async function play(scenario: Scenario): Promise<BotEngineEvent[]> {
  const stop = new AbortController();
  const steers = [...(scenario.steers ?? [])];
  const stored: BotEngineEvent[] = [];
  const events = runBotTurn(
    scenario.turn,
    {
      account: scenario.account,
      models: {
        open: (account) => createModelProvider(account, inMemoryTransport(scenario.replies)),
      },
      tools: scenario.tools.map(({ result, throws, ...tool }) => ({
        ...tool,
        async run() {
          if (!result) throw new Error(throws);
          return result;
        },
      })),
      steering: { take: async () => steers.shift() ?? [] },
    },
    stop.signal,
  );
  for await (const event of events) {
    stored.push(event);
    if (event.type === scenario.stopOn) stop.abort();
  }
  return stored;
}

async function main(): Promise<void> {
  const scenarios = (await json(process.stdin)) as Record<string, Scenario>;
  const turns: StandaloneRun['turns'] = {};
  for (const [name, scenario] of Object.entries(scenarios)) turns[name] = await play(scenario);
  const self = process.argv[1] as string;
  const loaded = Object.keys(createRequire(self).cache).filter((file) => file !== self);
  process.stdout.write(JSON.stringify({ turns, loaded } satisfies StandaloneRun));
}

/** Run by Node itself, not imported by the spec for its types. */
if (process.argv[1]?.endsWith('standalone-bot-turn.spec-support.ts')) void main();
