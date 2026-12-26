import type { ModelError } from '../models/model.errors.js';
import type {
  ImagePart,
  ModelMessage,
  ModelProvider,
  TextPart,
  Usage,
} from '../models/model.types.js';
import { createModelProvider } from '../models/model-registry.js';
import { RetryFailoverPolicy } from '../turn/failover.js';
import { runTurn } from '../turn/turn.js';
import type { TurnEvent, TurnPorts } from '../turn/turn.types.js';
import type {
  BotEngineEvent,
  BotEngineFailure,
  BotModelPort,
  BotToolData,
  BotTurnHost,
  BotTurnInput,
} from './bot-turn.types.js';
import { ToolLoopGuard } from './tool-loop-guard.js';
import {
  BOT_ENGINE_WORKING_EVERY_MS,
  describeError,
  failed,
  guardTurn,
  messageParts,
  runTool,
} from './turn-guard.js';

/**
 * Runs one turn of a bot on Oppenheimer's own loop
 * (`runTurn`), in this process, over what the host hands
 * it (`BotTurnHost`): the model as its state machine drives it, the host's
 * tools through `runTool` (the loop guard and the key's redaction) and the
 * stream through `guardTurn`, so it never throws, ends with exactly one
 * `done` and carries no key.
 *
 * What it does not do yet, each a later layer of the engine: compact a turn
 * that outgrows its window, and offer tools of its own (web search, a to-do
 * list), so a bot on it is told it has none (`engineCapabilities`).
 */
export function runBotTurn(
  turn: BotTurnInput,
  host: BotTurnHost,
  signal: AbortSignal,
): AsyncIterable<BotEngineEvent> {
  const apiKey = host.account?.apiKey ?? '';
  return guardTurn({ apiKey, scratchDir: turn.scratchDir, signal }, () => play(turn, host, signal));
}

/** An account's own provider, over HTTP: what a host that names no `models` gets. */
const providers: BotModelPort = { open: (account) => createModelProvider(account) };

function modelOf(host: BotTurnHost): ModelProvider {
  if (host.model) return host.model;
  const { provider, apiKey, baseUrl, accountId } = host.account;
  return (host.models ?? providers).open({
    provider,
    apiKey,
    ...(baseUrl ? { baseUrl } : {}),
    ...(accountId ? { accountId } : {}),
  });
}

async function* play(
  turn: BotTurnInput,
  host: BotTurnHost,
  signal: AbortSignal,
): AsyncGenerator<BotEngineEvent> {
  const apiKey = host.account?.apiKey ?? '';
  let model: ModelProvider;
  try {
    model = modelOf(host);
  } catch (error) {
    yield failed(describeError(error), 'credential');
    return;
  }

  const guard = new ToolLoopGuard();
  const data = new Map<string, BotToolData>();
  const byName = new Map(host.tools.map((tool) => [tool.name, tool]));
  const ports: TurnPorts = {
    model,
    tools: {
      list: host.tools.map((tool) => ({
        spec: { name: tool.name, description: tool.description, inputSchema: tool.inputSchema },
        readOnly: tool.readOnly === true,
      })),
      run: async (call, signal) => {
        const tool = byName.get(call.name);
        if (!tool) {
          return {
            content: [{ type: 'text', text: `There is no tool named ${call.name}.` }],
            isError: true,
          };
        }
        const result = await runTool(tool, call.input, {
          signal,
          apiKey,
          callId: call.id,
          guard,
        });
        if (result.data) data.set(call.id, result.data);
        return {
          content: [
            { type: 'text', text: result.content },
            ...(result.images ?? []).map((image): ImagePart => ({ type: 'image', ...image })),
          ],
          isError: result.isError,
        };
      },
    },
    failover: host.failover ?? new RetryFailoverPolicy(),
    ...(host.steering ? { steering: host.steering } : {}),
  };

  let usage: Usage | null = null;
  let lastInput = 0;
  let lastWorking = 0;
  for await (const event of runTurn(
    {
      model: turn.model,
      system: turn.systemPrompt,
      messages: conversation(turn),
      ...(turn.effort ? { effort: turn.effort } : {}),
      ...(turn.cacheKey ? { cacheKey: turn.cacheKey } : {}),
      ...(turn.maxSteps ? { maxSteps: turn.maxSteps } : {}),
    },
    ports,
    signal,
  )) {
    if (event.type === 'usage') {
      usage = event.total;
      lastInput = event.step.inputTokens;
      continue;
    }
    // A retry's wait is the turn still alive, not a stall.
    if (event.type === 'retrying') {
      lastWorking = Date.now();
      yield { type: 'working' };
      continue;
    }
    if (event.type === 'thinking.delta' || event.type === 'writing') {
      const now = Date.now();
      if (now - lastWorking >= BOT_ENGINE_WORKING_EVERY_MS) {
        lastWorking = now;
        yield { type: 'working' };
      }
      continue;
    }
    if (event.type === 'end') {
      if (usage) {
        yield {
          type: 'usage',
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          cacheReadTokens: usage.cacheReadTokens,
          cacheWriteTokens: usage.cacheWriteTokens,
          context: { tokens: lastInput, window: turn.contextWindow ?? null },
        };
      }
      yield doneOf(event);
      return;
    }
    yield* translate(event, data);
  }
}

/** The turn's events as the port's, a call's data handed back once with its end. */
function* translate(event: TurnEvent, data: Map<string, BotToolData>): Generator<BotEngineEvent> {
  switch (event.type) {
    case 'text.delta':
    case 'text.done':
      yield event;
      return;
    case 'tool.started':
      yield {
        type: 'tool.started',
        callId: event.call.id,
        name: event.call.name,
        input: event.call.input,
      };
      return;
    case 'tool.finished': {
      const made = data.get(event.call.id);
      data.delete(event.call.id);
      yield {
        type: 'tool.finished',
        callId: event.call.id,
        name: event.call.name,
        output: event.result.content
          .filter((part): part is TextPart => part.type === 'text')
          .map((part) => part.text)
          .join('\n'),
        isError: event.result.isError,
        ...(made ? { data: made } : {}),
      };
      return;
    }
    case 'steered':
      yield { type: 'steered', callId: event.afterCallId, steers: event.steers };
      return;
    default:
      return;
  }
}

function doneOf(end: Extract<TurnEvent, { type: 'end' }>): BotEngineEvent {
  switch (end.reason) {
    case 'answered':
      return { type: 'done', reason: 'completed' };
    case 'max_tokens':
      // Cut off: a tool call it was writing is lost and its words stop
      // mid-way, so it is not a completed turn.
      return failed(
        "The model's answer reached its output limit and was cut off before it finished. Ask for the work in smaller parts.",
      );
    case 'stopped':
      return { type: 'done', reason: 'cancelled' };
    case 'max_steps':
      return { type: 'done', reason: 'max_steps' };
    case 'refused':
      return failed('The provider declined to answer this request.', 'refused');
    case 'failed':
      return end.error ? failure(end.error) : failed('The turn failed.');
  }
}

/** A model error as the port's failure: its kind, and when a rate limit lifts. */
function failure(error: ModelError): BotEngineEvent {
  if (error.kind === 'rate_limited' && !error.outOfCredit) {
    return failed(error.message, 'rate_limit', { resetAt: error.resetAt });
  }
  return failed(error.message, FAILURE[error.kind]);
}

const FAILURE: Record<ModelError['kind'], BotEngineFailure> = {
  rate_limited: 'usage_limit',
  overloaded: 'unavailable',
  network: 'unavailable',
  auth: 'credential',
  bad_request: 'refused',
  context_too_long: 'context',
};

/**
 * The conversation as the turn reads it: the earlier turns as the text they
 * are stored as today, then this turn's message with its images.
 */
function conversation(request: BotTurnInput): ModelMessage[] {
  const earlier = request.history.map(
    (entry): ModelMessage =>
      entry.role === 'user'
        ? { role: 'user', content: [{ type: 'text', text: entry.text }] }
        : { role: 'assistant', content: [{ type: 'text', text: entry.text }] },
  );
  const parts = messageParts(request).map((part): TextPart | ImagePart =>
    part.type === 'text'
      ? { type: 'text', text: part.text }
      : { type: 'image', mimeType: part.mimeType, data: part.data },
  );
  return [...earlier, { role: 'user', content: parts }];
}
