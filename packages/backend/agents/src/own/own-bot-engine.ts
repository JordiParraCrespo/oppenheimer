import {
  createModelProvider,
  type ImagePart,
  type ModelError,
  type ModelMessage,
  type ModelProvider,
  RetryFailoverPolicy,
  runTurn,
  type TextPart,
  type TurnEvent,
  type TurnPorts,
  type Usage,
} from '@oppenheimer/backend-engine';
import {
  BOT_ENGINE_WORKING_EVERY_MS,
  BotEngine,
  type BotEngineEvent,
  type BotEngineFailure,
  type BotToolData,
  type BotTurnRequest,
} from '../bot-engine';
import { ToolLoopGuard } from '../tool-loop-guard';
import { describeError, failed, guardTurn, messageParts, runTool } from '../turn';

/**
 * A turn on Oppenheimer's own loop (`@oppenheimer/backend-engine`), behind
 * the same port as the SDK engines: the model through our provider port,
 * the turn as its state machine, our tools through `runTool` (the loop
 * guard and the key's redaction) and the stream through `guardTurn`.
 *
 * What it does not do yet, each a later layer of the engine: compact a
 * turn that outgrows its window, retry a refused call, and offer the
 * engine's own tools (web search, a to-do list), so a bot on it is told it
 * has none (`engineCapabilities`).
 */
export class OwnBotEngine extends BotEngine {
  run(request: BotTurnRequest): AsyncIterable<BotEngineEvent> {
    return guardTurn(request, () => this.turn(request));
  }

  private async *turn(request: BotTurnRequest): AsyncGenerator<BotEngineEvent> {
    let model: ModelProvider;
    try {
      model = createModelProvider({
        provider: request.provider,
        apiKey: request.apiKey,
        ...(request.baseUrl ? { baseUrl: request.baseUrl } : {}),
        ...(request.accountId ? { accountId: request.accountId } : {}),
      });
    } catch (error) {
      yield failed(describeError(error), 'credential');
      return;
    }

    const guard = new ToolLoopGuard();
    const data = new Map<string, BotToolData>();
    const byName = new Map(request.tools.map((tool) => [tool.name, tool]));
    const ports: TurnPorts = {
      model,
      tools: {
        list: request.tools.map((tool) => ({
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
            apiKey: request.apiKey,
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
      failover: new RetryFailoverPolicy(),
      ...(request.steering ? { steering: request.steering } : {}),
    };

    let usage: Usage | null = null;
    let lastInput = 0;
    let lastWorking = 0;
    for await (const event of runTurn(
      {
        model: request.model,
        system: request.systemPrompt,
        messages: conversation(request),
        ...(request.effort ? { effort: request.effort } : {}),
        ...(request.cacheKey ? { cacheKey: request.cacheKey } : {}),
        ...(request.maxSteps ? { maxSteps: request.maxSteps } : {}),
      },
      ports,
      request.signal,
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
            context: { tokens: lastInput, window: request.contextWindow ?? null },
          };
        }
        yield doneOf(event);
        return;
      }
      yield* translate(event, data);
    }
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
function conversation(request: BotTurnRequest): ModelMessage[] {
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
