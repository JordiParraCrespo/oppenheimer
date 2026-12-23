import type { ServerEvent, Transport } from '../transport/transport.js';
import { ModelError, type ModelErrorKind, providerDetail } from './model.errors.js';
import {
  effortFor,
  type ImagePart,
  type ModelCapabilities,
  type ModelEffort,
  type ModelEvent,
  type ModelMessage,
  type ModelProvider,
  type ModelRequest,
  type TextPart,
} from './model.types.js';
import {
  type MessageBuilder,
  parseJson,
  runModelStream,
  type StreamEnd,
  TOO_LONG,
} from './model-stream.js';

/** What sets one Anthropic-compatible endpoint apart from another. */
export interface AnthropicMessagesSettings {
  id: string;
  apiKey: string;
  baseUrl: string;
  /** Anthropic's own API takes `x-api-key`; the compatible endpoints a bearer token. */
  auth: 'x-api-key' | 'bearer';
  images: boolean;
  /** The effort levels the endpoint takes, lowest first; empty when it takes none. */
  effort: readonly ModelEffort[];
  defaultMaxOutputTokens: number;
}

const WIRE = 'anthropic-messages' as const;
const VERSION = '2023-06-01';

/**
 * Anthropic's Messages API over a streaming transport: Anthropic, and the
 * endpoints that speak it (z.ai's GLM, DeepSeek).
 *
 * The request marks two cache breakpoints, the system prompt and the last
 * message, so each request of a conversation reads the one before it from
 * the cache. Thinking is left to the model's default; `effort` goes to
 * `output_config.effort`. Thinking blocks are sent back unchanged with their
 * signature, as the API requires.
 */
export class AnthropicMessagesProvider implements ModelProvider {
  readonly wire = WIRE;

  constructor(
    private readonly settings: AnthropicMessagesSettings,
    private readonly transport: Transport,
  ) {}

  get id(): string {
    return this.settings.id;
  }

  capabilities(): ModelCapabilities {
    return {
      images: this.settings.images,
      effort: this.settings.effort,
      promptCache: 'explicit',
      contextWindow: null,
      transports: ['http'],
    };
  }

  stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelEvent> {
    const { id, apiKey, baseUrl, auth } = this.settings;
    return runModelStream(
      {
        provider: id,
        apiKey,
        transport: this.transport,
        request: {
          url: `${baseUrl.replace(/\/+$/, '')}/v1/messages`,
          headers: {
            'anthropic-version': VERSION,
            ...(auth === 'x-api-key'
              ? { 'x-api-key': apiKey }
              : { authorization: `Bearer ${apiKey}` }),
          },
          body: this.body(request),
        },
        read: (events, builder) => read(events, builder, id, apiKey),
        kindOfBody: (body) => kindOfError(body),
      },
      signal,
    );
  }

  private body(request: ModelRequest): Record<string, unknown> {
    const messages = toMessages(request.messages);
    const last = messages.at(-1)?.content.at(-1);
    if (last) last.cache_control = { type: 'ephemeral' };
    const effort = effortFor(request.effort, this.settings.effort);
    return {
      model: request.model,
      max_tokens: request.maxOutputTokens ?? this.settings.defaultMaxOutputTokens,
      stream: true,
      // A blank system prompt would be an empty text block, which the API refuses.
      ...(request.system.trim() === ''
        ? {}
        : {
            system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
          }),
      messages,
      ...(request.tools.length > 0
        ? {
            tools: request.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              input_schema: tool.inputSchema,
            })),
          }
        : {}),
      ...(effort ? { output_config: { effort } } : {}),
    };
  }
}

type Block = Record<string, unknown> & { cache_control?: { type: 'ephemeral' } };
type WireMessage = { role: 'user' | 'assistant'; content: Block[] };

/** Our messages as the API's: tool results are user blocks, and results in a row share one user message. */
function toMessages(messages: ModelMessage[]): WireMessage[] {
  const out: WireMessage[] = [];
  for (const message of messages) {
    if (message.role === 'user') {
      const content = contentBlocks(message.content);
      if (content.length > 0) out.push({ role: 'user', content });
    } else if (message.role === 'tool') {
      const content = contentBlocks(message.content);
      const block: Block = {
        type: 'tool_result',
        tool_use_id: message.callId,
        ...(content.length > 0 ? { content } : {}),
        ...(message.isError ? { is_error: true } : {}),
      };
      const previous = out.at(-1);
      if (previous?.role === 'user' && previous.content.every((b) => b.type === 'tool_result')) {
        previous.content.push(block);
      } else {
        out.push({ role: 'user', content: [block] });
      }
    } else {
      const content: Block[] = [];
      for (const part of message.content) {
        if (part.type === 'text') {
          if (part.text !== '') content.push({ type: 'text', text: part.text });
        } else if (part.type === 'thinking') {
          if (part.replay?.wire !== WIRE) continue;
          const kept = parseJson(part.replay.data) as {
            signature?: string;
            redacted?: string;
          } | null;
          if (kept?.redacted) content.push({ type: 'redacted_thinking', data: kept.redacted });
          else if (kept?.signature)
            content.push({ type: 'thinking', thinking: part.text, signature: kept.signature });
        } else {
          content.push({ type: 'tool_use', id: part.id, name: part.name, input: part.input });
        }
      }
      if (content.length > 0) out.push({ role: 'assistant', content });
    }
  }
  return out;
}

/** The API refuses a blank text block, which a command that printed nothing would make. */
function contentBlocks(parts: (TextPart | ImagePart)[]): Block[] {
  return parts.filter((part) => part.type !== 'text' || part.text.trim() !== '').map(contentBlock);
}

function contentBlock(part: TextPart | ImagePart): Block {
  return part.type === 'text'
    ? { type: 'text', text: part.text }
    : { type: 'image', source: { type: 'base64', media_type: part.mimeType, data: part.data } };
}

type Event = {
  type?: string;
  index?: number;
  message?: { usage?: WireUsage };
  content_block?: { type?: string; id?: string; name?: string; data?: string };
  delta?: {
    type?: string;
    text?: string;
    thinking?: string;
    signature?: string;
    partial_json?: string;
    stop_reason?: string | null;
  };
  usage?: WireUsage;
  error?: { type?: string; message?: string };
};
type WireUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
};

async function* read(
  events: AsyncIterable<ServerEvent>,
  builder: MessageBuilder,
  provider: string,
  apiKey: string,
): AsyncGenerator<ModelEvent, StreamEnd | null> {
  const blocks = new Map<number, { type: string; id?: string; signature: string }>();
  let stop: string | null = null;
  for await (const raw of events) {
    const event = parseJson(raw.data) as Event | null;
    if (!event) continue;
    switch (event.type) {
      case 'message_start':
        addUsage(builder, event.message?.usage);
        break;
      case 'content_block_start': {
        const block = event.content_block ?? {};
        const index = event.index ?? 0;
        blocks.set(index, { type: block.type ?? '', id: block.id, signature: '' });
        if (block.type === 'tool_use' && block.id && block.name)
          yield builder.toolStart(block.id, block.name);
        if (block.type === 'redacted_thinking' && block.data) {
          builder.thinkingReplay({ wire: WIRE, data: JSON.stringify({ redacted: block.data }) });
        }
        break;
      }
      case 'content_block_delta': {
        const delta = event.delta ?? {};
        const block = blocks.get(event.index ?? 0);
        if (delta.type === 'text_delta' && delta.text) yield builder.text(delta.text);
        else if (delta.type === 'thinking_delta' && delta.thinking)
          yield builder.thinking(delta.thinking);
        else if (delta.type === 'signature_delta' && block)
          block.signature += delta.signature ?? '';
        else if (delta.type === 'input_json_delta' && block?.id) {
          const step = builder.toolDelta(block.id, delta.partial_json ?? '');
          if (step) yield step;
        }
        break;
      }
      case 'content_block_stop': {
        const block = blocks.get(event.index ?? 0);
        if (block?.type === 'tool_use' && block.id) {
          const step = builder.toolEnd(block.id);
          if (step) yield step;
        } else if (block?.type === 'thinking' && block.signature) {
          builder.thinkingReplay({
            wire: WIRE,
            data: JSON.stringify({ signature: block.signature }),
          });
        }
        break;
      }
      case 'message_delta':
        stop = event.delta?.stop_reason ?? stop;
        addUsage(builder, event.usage);
        break;
      case 'message_stop':
        return endOf(stop, provider);
      case 'error': {
        const named = kindOfError(event) ?? { kind: 'overloaded' as const };
        const detail = providerDetail(event.error?.message ?? event.error?.type ?? 'error', apiKey);
        return {
          reason: 'error',
          error: new ModelError(named.kind, provider, `${provider}: ${detail}`, {
            outOfCredit: named.outOfCredit,
          }),
        };
      }
    }
  }
  return null;
}

function endOf(stop: string | null, provider: string): StreamEnd {
  switch (stop) {
    case 'tool_use':
      return { reason: 'tool_use' };
    case 'max_tokens':
      return { reason: 'max_tokens' };
    case 'refusal':
      return { reason: 'refused' };
    case 'model_context_window_exceeded':
      return {
        reason: 'error',
        error: new ModelError(
          'context_too_long',
          provider,
          `${provider}: the conversation is past the model's window`,
        ),
      };
    default:
      return { reason: 'end_turn' };
  }
}

/**
 * Usage arrives in pieces: Anthropic counts input on `message_start` and
 * output on `message_delta`, z.ai both on `message_delta`. Each figure is
 * the running total, so the larger one wins.
 */
function addUsage(builder: MessageBuilder, usage: WireUsage | undefined): void {
  if (!usage) return;
  const read = usage.cache_read_input_tokens ?? 0;
  const write = usage.cache_creation_input_tokens ?? 0;
  const input = (usage.input_tokens ?? 0) + read + write;
  builder.usage.inputTokens = Math.max(builder.usage.inputTokens, input);
  builder.usage.outputTokens = Math.max(builder.usage.outputTokens, usage.output_tokens ?? 0);
  builder.usage.cacheReadTokens = Math.max(builder.usage.cacheReadTokens, read);
  builder.usage.cacheWriteTokens = Math.max(builder.usage.cacheWriteTokens, write);
}

/** The API's error types, as the list's kinds. */
function kindOfError(body: unknown): { kind: ModelErrorKind; outOfCredit?: boolean } | null {
  const error = (body as Event | null)?.error;
  const message = error?.message ?? '';
  switch (error?.type) {
    case 'rate_limit_error':
      return { kind: 'rate_limited', outOfCredit: /spend limit|credit|quota/i.test(message) };
    case 'billing_error':
      return { kind: 'rate_limited', outOfCredit: true };
    case 'overloaded_error':
    case 'api_error':
      return { kind: 'overloaded' };
    case 'authentication_error':
    case 'permission_error':
      return { kind: 'auth' };
    case 'request_too_large':
      return { kind: 'context_too_long' };
    case 'invalid_request_error':
      if (TOO_LONG.test(message)) return { kind: 'context_too_long' };
      if (/credit balance/i.test(message)) return { kind: 'rate_limited', outOfCredit: true };
      return { kind: 'bad_request' };
    default:
      return null;
  }
}
