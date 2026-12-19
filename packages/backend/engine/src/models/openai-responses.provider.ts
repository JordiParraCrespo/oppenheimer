import type { ServerEvent, Transport } from '../transport/transport';
import { ModelError, type ModelErrorKind, providerDetail } from './model.errors';
import type {
  ImagePart,
  ModelCapabilities,
  ModelEvent,
  ModelMessage,
  ModelProvider,
  ModelRequest,
  TextPart,
} from './model.types';
import {
  KEY_REFUSED,
  type MessageBuilder,
  parseJson,
  runModelStream,
  type StreamEnd,
  TOO_LONG,
} from './model-stream';

/** What sets one Responses endpoint apart from another. */
export interface OpenAiResponsesSettings {
  id: string;
  apiKey: string;
  baseUrl: string;
  /** Sent on every request: ChatGPT's account and client headers. */
  headers?: Readonly<Record<string, string>>;
  images: boolean;
  /** Whether to ask for the reasoning back encrypted, to send it on the next request (nothing is stored on the provider's side). */
  reasoningReplay: boolean;
}

const WIRE = 'openai-responses' as const;

/**
 * OpenAI's Responses API over a streaming transport: OpenAI, ChatGPT's
 * Codex backend on a subscription sign-in, and xAI.
 *
 * Every request is `store: false`: the conversation is sent whole each time,
 * with the reasoning the provider returned encrypted, so nothing lives on
 * the provider's side and a request can go to any of its servers.
 * `cacheKey` becomes `prompt_cache_key`, which routes a conversation's
 * requests to the server holding its prefix.
 */
export class OpenAiResponsesProvider implements ModelProvider {
  readonly wire = WIRE;

  constructor(
    private readonly settings: OpenAiResponsesSettings,
    private readonly transport: Transport,
  ) {}

  get id(): string {
    return this.settings.id;
  }

  capabilities(): ModelCapabilities {
    return {
      images: this.settings.images,
      effort: true,
      promptCache: 'automatic',
      contextWindow: null,
      transports: ['http'],
    };
  }

  stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelEvent> {
    const { id, apiKey, baseUrl } = this.settings;
    return runModelStream(
      {
        provider: id,
        apiKey,
        transport: this.transport,
        request: {
          url: `${baseUrl.replace(/\/+$/, '')}/responses`,
          headers: { authorization: `Bearer ${apiKey}`, ...this.settings.headers },
          body: this.body(request),
        },
        read: (events, builder) => read(events, builder, id, apiKey),
        kindOfBody: (body) => kindOfError(errorOf(body)),
      },
      signal,
    );
  }

  private body(request: ModelRequest): Record<string, unknown> {
    return {
      model: request.model,
      instructions: request.system,
      input: toInput(request.messages),
      stream: true,
      store: false,
      parallel_tool_calls: true,
      ...(request.tools.length > 0
        ? {
            tools: request.tools.map((tool) => ({
              type: 'function',
              name: tool.name,
              description: tool.description,
              parameters: tool.inputSchema,
              strict: false,
            })),
          }
        : {}),
      ...(this.settings.reasoningReplay ? { include: ['reasoning.encrypted_content'] } : {}),
      ...(request.effort ? { reasoning: { effort: request.effort, summary: 'auto' } } : {}),
      ...(request.maxOutputTokens ? { max_output_tokens: request.maxOutputTokens } : {}),
      ...(request.cacheKey ? { prompt_cache_key: request.cacheKey } : {}),
    };
  }
}

type Item = Record<string, unknown>;

function toInput(messages: ModelMessage[]): Item[] {
  const input: Item[] = [];
  for (const message of messages) {
    if (message.role === 'user') {
      input.push({ role: 'user', content: message.content.map(inputPart) });
    } else if (message.role === 'tool') {
      const text = message.content.every((part) => part.type === 'text');
      input.push({
        type: 'function_call_output',
        call_id: message.callId,
        output: text
          ? message.content.map((part) => (part as TextPart).text).join('\n')
          : message.content.map(inputPart),
      });
    } else {
      for (const part of message.content) {
        if (part.type === 'text') {
          if (part.text !== '') {
            input.push({
              type: 'message',
              role: 'assistant',
              content: [{ type: 'output_text', text: part.text }],
            });
          }
        } else if (part.type === 'thinking') {
          if (part.replay?.wire === WIRE) input.push(parseJson(part.replay.data) as Item);
        } else {
          input.push({
            type: 'function_call',
            call_id: part.id,
            name: part.name,
            arguments: JSON.stringify(part.input),
          });
        }
      }
    }
  }
  return input;
}

function inputPart(part: TextPart | ImagePart): Item {
  return part.type === 'text'
    ? { type: 'input_text', text: part.text }
    : { type: 'input_image', image_url: `data:${part.mimeType};base64,${part.data}` };
}

type WireError = {
  code?: string | number | null;
  type?: string;
  status?: string;
  message?: string;
};
type WireItem = {
  type?: string;
  id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  encrypted_content?: string;
  summary?: { type?: string; text?: string }[];
};
type Event = {
  type?: string;
  item?: WireItem;
  item_id?: string;
  delta?: string;
  response?: {
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      input_tokens_details?: { cached_tokens?: number };
    };
    incomplete_details?: { reason?: string } | null;
    error?: WireError | null;
  };
} & WireError;

async function* read(
  events: AsyncIterable<ServerEvent>,
  builder: MessageBuilder,
  provider: string,
  apiKey: string,
): AsyncGenerator<ModelEvent, StreamEnd | null> {
  const calls = new Map<string, string>();
  let refused = false;
  for await (const raw of events) {
    const event = parseJson(raw.data) as Event | null;
    if (!event) continue;
    switch (event.type) {
      case 'response.output_item.added':
        if (event.item?.type === 'function_call' && event.item.call_id && event.item.name) {
          if (event.item.id) calls.set(event.item.id, event.item.call_id);
          yield builder.toolStart(event.item.call_id, event.item.name);
        }
        break;
      case 'response.output_text.delta':
        if (event.delta) yield builder.text(event.delta);
        break;
      case 'response.refusal.delta':
        refused = true;
        if (event.delta) yield builder.text(event.delta);
        break;
      case 'response.reasoning_summary_text.delta':
        if (event.delta) yield builder.thinking(event.delta);
        break;
      case 'response.function_call_arguments.delta': {
        const id = event.item_id ? calls.get(event.item_id) : undefined;
        const step = id && event.delta ? builder.toolDelta(id, event.delta) : null;
        if (step) yield step;
        break;
      }
      case 'response.output_item.done': {
        const item = event.item;
        if (item?.type === 'function_call' && item.call_id) {
          const step = builder.toolEnd(item.call_id, item.arguments);
          if (step) yield step;
        } else if (item?.type === 'reasoning' && item.encrypted_content) {
          builder.thinkingReplay({
            wire: WIRE,
            data: JSON.stringify({
              type: 'reasoning',
              ...(item.id ? { id: item.id } : {}),
              summary: item.summary ?? [],
              encrypted_content: item.encrypted_content,
            }),
          });
        }
        break;
      }
      case 'response.completed':
        addUsage(builder, event.response?.usage);
        if (refused) return { reason: 'refused' };
        return { reason: builder.toolCalls > 0 ? 'tool_use' : 'end_turn' };
      case 'response.incomplete': {
        addUsage(builder, event.response?.usage);
        const reason = event.response?.incomplete_details?.reason;
        return { reason: reason === 'content_filter' ? 'refused' : 'max_tokens' };
      }
      case 'response.failed':
        return failure(event.response?.error ?? {}, provider, apiKey);
      case 'error':
        return failure(event, provider, apiKey);
    }
  }
  return null;
}

function failure(error: WireError, provider: string, apiKey: string): StreamEnd {
  const named = kindOfError(error) ?? { kind: 'overloaded' as const };
  const detail = providerDetail(error.message ?? error.code ?? 'error', apiKey);
  return {
    reason: 'error',
    error: new ModelError(named.kind, provider, `${provider}: ${detail}`, {
      outOfCredit: named.outOfCredit,
    }),
  };
}

function addUsage(builder: MessageBuilder, usage: NonNullable<Event['response']>['usage']): void {
  if (!usage) return;
  builder.usage.inputTokens = usage.input_tokens ?? 0;
  builder.usage.outputTokens = usage.output_tokens ?? 0;
  builder.usage.cacheReadTokens = usage.input_tokens_details?.cached_tokens ?? 0;
}

/**
 * An OpenAI-family error, whatever shape it came in: OpenAI's
 * `{error: {code, type, message}}`, Gemini's list of one with a numeric
 * `code` and a `status` word, xAI's `{code, error: "<message>"}`.
 */
export function errorOf(body: unknown): WireError | undefined {
  const value = (Array.isArray(body) ? body[0] : body) as
    | { error?: unknown; code?: unknown }
    | null
    | undefined;
  if (!value || typeof value !== 'object') return undefined;
  const { error } = value;
  if (typeof error === 'string') return { message: error, code: String(value.code ?? '') };
  if (error && typeof error === 'object') return error as WireError;
  return undefined;
}

/** OpenAI's error codes, and Gemini's status words, as the list's kinds. */
export function kindOfError(
  error: WireError | undefined,
): { kind: ModelErrorKind; outOfCredit?: boolean } | null {
  if (!error) return null;
  const code = String(error.code ?? error.type ?? '');
  const status = String(error.status ?? '');
  const message = String(error.message ?? '');
  if (code === 'insufficient_quota') return { kind: 'rate_limited', outOfCredit: true };
  if (code === 'rate_limit_exceeded' || code === 'rate_limit_error') {
    return { kind: 'rate_limited', outOfCredit: false };
  }
  // Gemini answers both a per-minute limit and an empty prepaid balance as
  // RESOURCE_EXHAUSTED: the words decide which (`OUT_OF_CREDIT`).
  if (status === 'RESOURCE_EXHAUSTED') return { kind: 'rate_limited' };
  if (code === 'context_length_exceeded' || TOO_LONG.test(message))
    return { kind: 'context_too_long' };
  if (
    code === 'invalid_api_key' ||
    code === 'authentication_error' ||
    status === 'UNAUTHENTICATED' ||
    status === 'PERMISSION_DENIED' ||
    KEY_REFUSED.test(message)
  ) {
    return { kind: 'auth' };
  }
  if (
    code === 'server_error' ||
    code === 'server_is_overloaded' ||
    code === 'overloaded_error' ||
    status === 'UNAVAILABLE' ||
    status === 'INTERNAL'
  ) {
    return { kind: 'overloaded' };
  }
  if (
    code === 'invalid_request_error' ||
    code === 'invalid_prompt' ||
    status === 'INVALID_ARGUMENT'
  ) {
    return { kind: 'bad_request' };
  }
  return null;
}
