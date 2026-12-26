import type { ServerEvent, Transport } from '../transport/transport.js';
import { ModelError, providerDetail } from './model.errors.js';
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
import { type MessageBuilder, parseJson, runModelStream, type StreamEnd } from './model-stream.js';
import { errorOf, kindOfError, type WireError } from './openai-errors.js';

/** What sets one Chat Completions endpoint apart from another. */
export interface OpenAiChatCompletionsSettings {
  id: string;
  apiKey: string;
  baseUrl: string;
  images: boolean;
  /** The effort levels the endpoint takes, lowest first; empty when it takes none. */
  effort: readonly ModelEffort[];
}

const WIRE = 'openai-chat-completions' as const;

/**
 * OpenAI's Chat Completions over a streaming transport: Gemini's
 * OpenAI-compatible endpoint, and any other that speaks it.
 *
 * A tool call may carry `extra_content` (Gemini's thought signature), which
 * Gemini refuses the next step without; it is kept on the call and sent
 * back with it.
 */
export class OpenAiChatCompletionsProvider implements ModelProvider {
  readonly wire = WIRE;

  constructor(
    private readonly settings: OpenAiChatCompletionsSettings,
    private readonly transport: Transport,
  ) {}

  get id(): string {
    return this.settings.id;
  }

  capabilities(): ModelCapabilities {
    return {
      images: this.settings.images,
      effort: this.settings.effort,
      promptCache: 'automatic',
      contextWindow: null,
      transports: ['http'],
    };
  }

  stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelEvent> {
    const { id, apiKey, baseUrl } = this.settings;
    const effort = effortFor(request.effort, this.settings.effort);
    return runModelStream(
      {
        provider: id,
        apiKey,
        transport: this.transport,
        request: {
          url: `${baseUrl.replace(/\/+$/, '')}/chat/completions`,
          headers: { authorization: `Bearer ${apiKey}` },
          body: {
            model: request.model,
            messages: toMessages(request.system, request.messages),
            stream: true,
            stream_options: { include_usage: true },
            ...(request.tools.length > 0
              ? {
                  tools: request.tools.map((tool) => ({
                    type: 'function',
                    function: {
                      name: tool.name,
                      description: tool.description,
                      parameters: tool.inputSchema,
                    },
                  })),
                }
              : {}),
            ...(effort ? { reasoning_effort: effort } : {}),
            ...(request.maxOutputTokens ? { max_completion_tokens: request.maxOutputTokens } : {}),
          },
        },
        read: (events, builder) => read(events, builder, id, apiKey),
        kindOfBody: (body) => kindOfError(errorOf(body)),
      },
      signal,
    );
  }
}

type WireMessage = Record<string, unknown>;

/**
 * Our messages as Chat Completions': a tool result's text is its `tool`
 * message, and its images follow the results as one user message, since a
 * `tool` message carries text only.
 */
function toMessages(system: string, messages: ModelMessage[]): WireMessage[] {
  const out: WireMessage[] = system.trim() === '' ? [] : [{ role: 'system', content: system }];
  let images: ImagePart[] = [];
  const flushImages = () => {
    if (images.length === 0) return;
    out.push({ role: 'user', content: images.map(contentPart) });
    images = [];
  };
  for (const message of messages) {
    if (message.role !== 'tool') flushImages();
    if (message.role === 'user') {
      out.push({ role: 'user', content: message.content.map(contentPart) });
    } else if (message.role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: message.callId,
        content: message.content
          .filter((part): part is TextPart => part.type === 'text')
          .map((part) => part.text)
          .join('\n'),
      });
      images.push(...message.content.filter((part): part is ImagePart => part.type === 'image'));
    } else {
      const text = message.content
        .filter((part): part is TextPart => part.type === 'text')
        .map((part) => part.text)
        .join('');
      const calls = message.content.flatMap((part) =>
        part.type === 'tool_call'
          ? [
              {
                id: part.id,
                type: 'function',
                function: { name: part.name, arguments: JSON.stringify(part.input) },
                ...(part.replay?.wire === WIRE
                  ? { extra_content: parseJson(part.replay.data) }
                  : {}),
              },
            ]
          : [],
      );
      out.push({
        role: 'assistant',
        content: text === '' ? null : text,
        ...(calls.length > 0 ? { tool_calls: calls } : {}),
      });
    }
  }
  flushImages();
  return out;
}

function contentPart(part: TextPart | ImagePart): WireMessage {
  return part.type === 'text'
    ? { type: 'text', text: part.text }
    : { type: 'image_url', image_url: { url: `data:${part.mimeType};base64,${part.data}` } };
}

type Chunk = {
  error?: WireError;
  choices?: {
    finish_reason?: string | null;
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: {
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
        extra_content?: unknown;
      }[];
    };
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  } | null;
};

async function* read(
  events: AsyncIterable<ServerEvent>,
  builder: MessageBuilder,
  provider: string,
  apiKey: string,
): AsyncGenerator<ModelEvent, StreamEnd | null> {
  const calls: { id: string; extra?: unknown }[] = [];
  const current = new Map<number, { id: string; extra?: unknown }>();
  let finish: string | null = null;
  let finished = false;
  for await (const raw of events) {
    if (raw.data === '[DONE]') {
      finished = true;
      break;
    }
    const chunk = parseJson(raw.data) as Chunk | null;
    if (!chunk) continue;
    if (chunk.error) {
      const named = kindOfError(chunk.error) ?? { kind: 'overloaded' as const };
      const detail = providerDetail(chunk.error.message ?? chunk.error.code ?? 'error', apiKey);
      return {
        reason: 'error',
        error: new ModelError(named.kind, provider, `${provider}: ${detail}`, {
          outOfCredit: named.outOfCredit,
        }),
      };
    }
    if (chunk.usage) {
      const cached = chunk.usage.prompt_tokens_details?.cached_tokens ?? 0;
      builder.usage.inputTokens = chunk.usage.prompt_tokens ?? 0;
      builder.usage.outputTokens = chunk.usage.completion_tokens ?? 0;
      builder.usage.cacheReadTokens = cached;
    }
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta ?? {};
    if (delta.reasoning_content) yield builder.thinking(delta.reasoning_content);
    if (delta.content) yield builder.text(delta.content);
    for (const call of delta.tool_calls ?? []) {
      // A chunk names its call by index; a new id is a new call even at an
      // index already open, since Gemini can send parallel calls without one.
      const index = call.index ?? 0;
      let open = current.get(index);
      if (call.id && call.function?.name && call.id !== open?.id) {
        open = { id: call.id };
        current.set(index, open);
        calls.push(open);
        yield builder.toolStart(call.id, call.function.name);
      }
      if (!open) continue;
      if (call.extra_content !== undefined) open.extra = call.extra_content;
      if (call.function?.arguments) {
        const step = builder.toolDelta(open.id, call.function.arguments);
        if (step) yield step;
      }
    }
    if (choice.finish_reason) {
      finish = choice.finish_reason;
      finished = true;
    }
  }
  if (!finished) return null;
  if (finish === 'length') return { reason: 'max_tokens' };
  if (finish === 'content_filter') return { reason: 'refused' };
  // Only a clean finish closes the calls: one cut off by the limit or a
  // filter has unfinished arguments and stays out of the message, as on the
  // other wires.
  for (const call of calls) {
    const step = builder.toolEnd(
      call.id,
      undefined,
      call.extra === undefined ? undefined : { wire: WIRE, data: JSON.stringify(call.extra) },
    );
    if (step) yield step;
  }
  return { reason: builder.toolCalls > 0 ? 'tool_use' : 'end_turn' };
}
