import type { ModelError } from './model.errors.js';

/**
 * The wire format an adapter speaks. One adapter per format, not per company:
 * GLM and DeepSeek speak Anthropic Messages, xAI and ChatGPT's Codex backend
 * OpenAI Responses, Gemini OpenAI Chat Completions.
 */
export type WireFormat = 'anthropic-messages' | 'openai-responses' | 'openai-chat-completions';

/** How hard the model thinks. An adapter maps it to what its wire takes; one that takes none ignores it. */
export type ModelEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

const EFFORT_ORDER: readonly ModelEffort[] = ['low', 'medium', 'high', 'xhigh', 'max'];

/**
 * The level a provider is sent for the one asked: the highest it takes at or
 * below it, else its lowest; none when it takes none. A level past what the
 * provider knows is refused with a 400 on every call, so it is never sent.
 */
export function effortFor(
  asked: ModelEffort | null | undefined,
  takes: readonly ModelEffort[],
): ModelEffort | null {
  if (!asked || takes.length === 0) return null;
  const rank = EFFORT_ORDER.indexOf(asked);
  const below = takes.filter((level) => EFFORT_ORDER.indexOf(level) <= rank);
  return below.at(-1) ?? takes[0] ?? null;
}

export interface TextPart {
  type: 'text';
  text: string;
}

/** The formats every provider that reads images takes. */
export interface ImagePart {
  type: 'image';
  mimeType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
  /** The bytes, base64-encoded. */
  data: string;
}

/**
 * What a provider hands back with a part so the next request can carry it
 * unchanged (Anthropic's thinking signature, the Responses API's encrypted
 * reasoning, Gemini's thought signature). Opaque outside the adapter that
 * wrote it; an adapter of another wire format drops it.
 */
export interface Replay {
  wire: WireFormat;
  data: string;
}

/** The model's reasoning, as much as the provider shows of it (often a summary, sometimes empty). */
export interface ThinkingPart {
  type: 'thinking';
  text: string;
  replay?: Replay;
}

export interface ToolCallPart {
  type: 'tool_call';
  /** The provider's id for the call; its result names it. */
  id: string;
  name: string;
  /** The parsed arguments. `{}` when the model sent none. */
  input: unknown;
  /**
   * Set when the arguments the model sent are not a JSON object: `input` is
   * then `{}`, and the turn answers the call with an error that says so
   * rather than running the tool.
   */
  inputError?: string;
  replay?: Replay;
}

export interface UserMessage {
  role: 'user';
  content: (TextPart | ImagePart)[];
}

export interface AssistantMessage {
  role: 'assistant';
  content: (TextPart | ThinkingPart | ToolCallPart)[];
}

/** One tool call's result. Every call the model made gets exactly one. */
export interface ToolResultMessage {
  role: 'tool';
  callId: string;
  name: string;
  content: (TextPart | ImagePart)[];
  isError?: boolean;
}

export type ModelMessage = UserMessage | AssistantMessage | ToolResultMessage;

/** One tool the model may call, described by JSON Schema. */
export interface ToolSpec {
  /** snake_case; the name the model sees. */
  name: string;
  description: string;
  /** JSON Schema of an object: the tool's input. */
  inputSchema: Record<string, unknown>;
}

export interface ModelRequest {
  model: string;
  system: string;
  /** Oldest first; the last is a user message or a tool result. */
  messages: ModelMessage[];
  tools: ToolSpec[];
  /** Absent or null: the model's own default. */
  effort?: ModelEffort | null;
  /** Absent: the adapter's default. */
  maxOutputTokens?: number;
  /**
   * A stable id for the conversation, the same on every request of it, so a
   * provider whose prompt cache lives per server sends them to the same one
   * (the Responses API's `prompt_cache_key`). Ignored where the wire has no
   * such field.
   */
  cacheKey?: string;
}

/** Tokens one model call spent. `inputTokens` counts cached input too. */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/**
 * Why the stream ended:
 * - `end_turn`: the model answered.
 * - `tool_use`: the model called tools and waits for their results.
 * - `max_tokens`: the answer hit `maxOutputTokens`.
 * - `refused`: the provider's safety layer declined.
 * - `aborted`: the caller's signal fired; `message` keeps what arrived.
 * - `error`: `error` says what went wrong.
 */
export type StopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'refused' | 'aborted' | 'error';

/**
 * What a model call streams. Every stream ends with exactly one `done`,
 * last, and never throws: a failure is a `done` with `reason: 'error'`.
 */
export type ModelEvent =
  | { type: 'text.delta'; text: string }
  | { type: 'thinking.delta'; text: string }
  | { type: 'tool_call.start'; id: string; name: string }
  | { type: 'tool_call.delta'; id: string; json: string }
  | { type: 'tool_call.end'; call: ToolCallPart }
  | {
      type: 'done';
      reason: StopReason;
      /** The assistant's message as it stands: complete parts only, partial text kept. */
      message: AssistantMessage;
      usage: Usage;
      error?: ModelError;
    };

/** What the program must know about a provider before it asks. */
export interface ModelCapabilities {
  images: boolean;
  /** The effort levels the provider takes, lowest first; empty when it takes none. */
  effort: readonly ModelEffort[];
  /** `explicit`: the adapter marks what to cache; `automatic`: the provider caches prefixes itself. */
  promptCache: 'explicit' | 'automatic' | 'none';
  /** In tokens, when the provider says; otherwise the caller's catalog knows. */
  contextWindow: number | null;
  transports: readonly ('http' | 'websocket')[];
}

/** The port the turn talks to models through. */
export interface ModelProvider {
  /** The provider's id (`anthropic`, `glm`, `openai`…), for logs and the chat. */
  readonly id: string;
  readonly wire: WireFormat;
  capabilities(model: string): ModelCapabilities;
  stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelEvent>;
}
