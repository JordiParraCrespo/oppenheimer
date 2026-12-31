import { isRequestRefusal } from '@oppenheimer/agents-sdk/adapter';
import type { BotEngineEvent, BotEngineFailure, BotPlanLimits } from '../bot-engine';
import { describeError, failed, failureOf, resetFromHeaders, type ToolCallData } from '../turn';

/**
 * The part of the OpenAI Agents SDK's `RunStreamEvent` this package reads,
 * as plain structure: the translation is tested against it without the SDK.
 */
export type OpenAiStreamEvent =
  | {
      type: 'raw_model_stream_event';
      data: {
        type: string;
        delta?: string;
        /** The Responses API's own event, on a `model` event. */
        event?: { type?: string; response?: { error?: unknown } };
        response?: {
          usage?: {
            inputTokens?: number;
            outputTokens?: number;
            /**
             * The Responses API's `input_tokens_details` as the SDK copies it,
             * one per request or a list. A provider may nest objects in it
             * (ChatGPT's `cache_write_tokens_details`), so only a number is a count.
             */
            inputTokensDetails?: TokenDetails | TokenDetails[];
          };
        };
      };
    }
  | {
      type: 'run_item_stream_event';
      name: string;
      item: { type: string; rawItem?: unknown; output?: unknown };
    }
  | { type: 'agent_updated_stream_event' };

/** Token counts by kind, which a provider may nest by sub-kind (the SDK's shape since 0.21). */
type TokenDetails = { [kind: string]: number | TokenDetails };

type RawItem = {
  type?: string;
  callId?: string;
  name?: string;
  arguments?: string;
  content?: unknown;
};

/** One kind of a response's input, from its details: one record, or one per request. */
function inputTokensOf(
  kind: 'cached_tokens' | 'cache_write_tokens',
  details: TokenDetails | TokenDetails[] | undefined,
): number {
  const records = [details ?? []].flat();
  return records.reduce((sum, record) => {
    const count = record[kind];
    return sum + (typeof count === 'number' ? count : 0);
  }, 0);
}

function parseArguments(text: string | undefined): unknown {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function messageText(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .map((part: { type?: string; text?: string; refusal?: string }) =>
      part.type === 'output_text'
        ? (part.text ?? '')
        : part.type === 'refusal'
          ? (part.refusal ?? '')
          : '',
    )
    .join('');
}

function outputText(output: unknown): string {
  if (typeof output === 'string') return output;
  // A tool that also shows images answers in parts: its words are the output.
  if (Array.isArray(output)) {
    return output
      .filter((part) => part?.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text as string)
      .join('');
  }
  if (output && typeof output === 'object' && (output as { type?: string }).type === 'text') {
    return String((output as { text?: unknown }).text ?? '');
  }
  return output === undefined ? '' : JSON.stringify(output);
}

/**
 * Turns the OpenAI Agents SDK's stream events into the engine's events, and
 * the run's end into `usage` and `done`. Whether a tool call failed is not
 * in the SDK's event, nor what the call made; the adapter records both as
 * it runs the tool, and passes them in. The context is what the last
 * response was sent (each call sends the whole conversation, so the last is
 * the most); the SDK does not say the model's window, so it goes without.
 */
export class OpenAiEventTranslator {
  private inputTokens = 0;
  private outputTokens = 0;
  private cachedTokens = 0;
  private writtenTokens = 0;
  private sawUsage = false;
  private lastInput = 0;
  /**
   * OpenAI's error for a `response.failed`, read off the raw event: the
   * error the SDK then ends the run with keeps none of it.
   */
  private failedResponse: Error | null = null;

  constructor(
    private readonly toolFailed: (callId: string) => boolean,
    private readonly made: ToolCallData,
  ) {}

  translate(event: OpenAiStreamEvent): BotEngineEvent[] {
    if (event.type === 'raw_model_stream_event') {
      const { data } = event;
      if (data.type === 'model' && data.event?.type === 'response.failed')
        this.failedResponse = responseError(data.event.response?.error);
      if (data.type === 'output_text_delta' && data.delta)
        return [{ type: 'text.delta', text: data.delta }];
      if (data.type === 'response_done' && data.response?.usage) {
        this.sawUsage = true;
        this.lastInput = data.response.usage.inputTokens ?? 0;
        this.inputTokens += this.lastInput;
        this.outputTokens += data.response.usage.outputTokens ?? 0;
        this.cachedTokens += inputTokensOf('cached_tokens', data.response.usage.inputTokensDetails);
        this.writtenTokens += inputTokensOf(
          'cache_write_tokens',
          data.response.usage.inputTokensDetails,
        );
      }
      return [];
    }
    if (event.type !== 'run_item_stream_event') return [];

    const raw = (event.item.rawItem ?? {}) as RawItem;
    switch (event.name) {
      case 'message_output_created': {
        const text = messageText(raw.content);
        return text ? [{ type: 'text.done', text }] : [];
      }
      case 'tool_called':
        if (raw.type !== 'function_call' || !raw.callId || !raw.name) return [];
        return [
          {
            type: 'tool.started',
            callId: raw.callId,
            name: raw.name,
            input: parseArguments(raw.arguments),
          },
        ];
      case 'tool_output': {
        if (raw.type !== 'function_call_result' || !raw.callId || !raw.name) return [];
        return this.made.finished({
          callId: raw.callId,
          name: raw.name,
          output: outputText(event.item.output),
          isError: this.toolFailed(raw.callId),
        });
      }
      default:
        return [];
    }
  }

  /**
   * `usage` when a response reported it, then the one `done` for how the run
   * ended. `limits` are the subscription's windows as its last answer said
   * them, for an endpoint that reports them (ChatGPT's).
   */
  finish(thrown: unknown, limits: BotPlanLimits | null = null): BotEngineEvent[] {
    const error = this.failedResponse ?? thrown;
    const events: BotEngineEvent[] = [];
    if (this.sawUsage) {
      events.push({
        type: 'usage',
        inputTokens: this.inputTokens,
        outputTokens: this.outputTokens,
        cacheReadTokens: this.cachedTokens,
        ...(this.writtenTokens > 0 ? { cacheWriteTokens: this.writtenTokens } : {}),
        ...(this.lastInput > 0 ? { context: { tokens: this.lastInput, window: null } } : {}),
        ...(limits ? { limits } : {}),
      });
    }
    if (error === undefined || error === null) {
      events.push({ type: 'done', reason: 'completed' });
    } else if (error instanceof Error && error.name === 'MaxTurnsExceededError') {
      events.push({ type: 'done', reason: 'max_steps' });
    } else {
      const failure = openAiFailureOf(error);
      // A spent quota is a 429 too, but waiting for Retry-After does not bring it back.
      events.push(
        failure === 'rate_limit'
          ? failed(describeError(error), failure, rateLimitOf(error) ?? { resetAt: null })
          : failed(describeError(error), failure),
      );
    }
    return events;
  }
}

/**
 * The kind of an OpenAI failure. A stream OpenAI opened with a 200 and then
 * failed has no status for `failureOf` to read; its error's own `code` (an
 * `error` event) or `type` (a Chat Completions-shaped one) says whose
 * failure it was.
 */
function openAiFailureOf(error: unknown): BotEngineFailure {
  const { code, type } = (error ?? {}) as { code?: unknown; type?: unknown };
  if (PROVIDER_SIDE.has(code) || PROVIDER_SIDE.has(type)) return 'unavailable';
  if (isRequestRefusal(code)) return 'refused';
  return FAILURE_OF_CODE.get(code) ?? failureOf(error);
}

/** The other failures an OpenAI error's `code` names, whether it came with a status or in the stream. */
const FAILURE_OF_CODE: ReadonlyMap<unknown, BotEngineFailure> = new Map([
  ['rate_limit_exceeded', 'rate_limit'],
  ['slow_down', 'rate_limit'],
  ['insufficient_quota', 'usage_limit'],
  ['context_length_exceeded', 'context'],
]);

/**
 * The codes that say the failure was on the provider's side: the public
 * API's `server_error`, and `server_is_overloaded`, which ChatGPT's Codex
 * backend fails a response with when it is overloaded (the Codex CLI reads
 * it as overloaded too).
 */
const PROVIDER_SIDE: ReadonlySet<unknown> = new Set(['server_error', 'server_is_overloaded']);

/** A `response.failed`'s error as the error the run ended with: OpenAI's words, and its code. */
function responseError(raw: unknown): Error {
  const { code, message } = (raw ?? {}) as { code?: unknown; message?: unknown };
  const error = new Error(
    typeof message === 'string' && message ? message : 'OpenAI failed the response.',
  );
  return Object.assign(error, { code });
}

/**
 * A refusal for rate or quota: the OpenAI client's error for a `429`, with
 * when the provider may be called again from its `Retry-After` headers.
 */
function rateLimitOf(error: unknown): { resetAt: Date | null } | null {
  const refused = error as { status?: unknown; headers?: unknown } | null;
  if (!refused || typeof refused !== 'object' || refused.status !== 429) return null;
  const headers = refused.headers;
  const read = (name: string): string | null => {
    if (headers instanceof Headers) return headers.get(name);
    if (headers && typeof headers === 'object') {
      const value = (headers as Record<string, unknown>)[name];
      return typeof value === 'string' ? value : null;
    }
    return null;
  };
  return { resetAt: resetFromHeaders(read) };
}
