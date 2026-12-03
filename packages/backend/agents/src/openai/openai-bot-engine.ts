import type { AgentInputItem } from '@openai/agents';
import {
  BotEngine,
  type BotEngineEvent,
  type BotTurnRequest,
  compactionThreshold,
} from '../bot-engine';
import { deliverSteers, failed, guardTurn, messageParts, runTool, ToolCallData } from '../turn';
import { CodexLimitsRecorder } from './codex-limits';
import { TurnCompactor } from './openai-compaction';
import { OpenAiEventTranslator, type OpenAiStreamEvent } from './openai-events';
import { ThoughtSignatures } from './thought-signatures';

/**
 * A non-strict tool's parameters as the SDK types them. The SDK sends the
 * schema as it is given, but its type asks for fields (`properties`,
 * `required`, `additionalProperties: true`) a valid JSON Schema need not
 * have; `toolParameters` is the one place ours is taken as this.
 */
type JsonObjectSchema = {
  type: 'object';
  properties: Record<string, Record<string, unknown>>;
  required: string[];
  additionalProperties: true;
};

function toolParameters(inputSchema: Record<string, unknown>): JsonObjectSchema {
  return inputSchema as JsonObjectSchema;
}

/** The part of the SDK's streamed result this adapter reads. */
interface OpenAiRun extends AsyncIterable<OpenAiStreamEvent> {
  readonly completed: Promise<void>;
  readonly error: unknown;
}

/** The history as Responses API input items, then this turn's message. */
function inputItems(request: BotTurnRequest): AgentInputItem[] {
  return [
    ...request.history.map(
      ({ role, text }): AgentInputItem =>
        role === 'user'
          ? { type: 'message', role: 'user', content: text }
          : {
              type: 'message',
              role: 'assistant',
              status: 'completed',
              content: [{ type: 'output_text', text }],
            },
    ),
    userMessage(request),
  ];
}

/** This turn's message: its text, or its parts (`messageParts`) as input parts. */
function userMessage(request: BotTurnRequest): AgentInputItem {
  if (!request.images?.length) return { type: 'message', role: 'user', content: request.message };
  return {
    type: 'message',
    role: 'user',
    content: messageParts(request).map((part) =>
      part.type === 'image'
        ? { type: 'input_image' as const, image: `data:${part.mimeType};base64,${part.data}` }
        : { type: 'input_text' as const, text: part.text },
    ),
  };
}

/**
 * What an endpoint requires a turn's requests to carry, besides their input
 * and effort: the settings the SDK names, and `providerData`, the fields it
 * has none for, which it spreads into the request body as they are.
 */
export interface ResponsesModelSettings {
  /** Whether the provider keeps the response; ChatGPT's backend takes only `false`. */
  store?: boolean;
  providerData?: Record<string, unknown>;
}

/**
 * Where a turn's requests go and what they carry besides its effort: the
 * endpoint, the model settings it requires, and how it differs from OpenAI's
 * own Responses API. A subclass states its endpoint's differences here, and
 * `stream` reads each field in one place.
 */
export interface ResponsesEndpoint {
  baseUrl?: string;
  modelSettings: ResponsesModelSettings;
  /**
   * The endpoint answers with the subscription's usage windows in its
   * headers (ChatGPT's Codex backend), which the turn's `usage` then carries.
   */
  reportsPlanLimits?: boolean;
  /**
   * The endpoint serves Chat Completions and not the Responses API (the
   * Gemini API's OpenAI-compatible one). A turn's requests then carry no
   * `prompt_cache_key`, which such an endpoint does not document, and a
   * tool's images do not reach the model: Chat Completions takes a tool's
   * output as text only, so the SDK sends its words.
   */
  chatCompletions?: true;
  /**
   * The endpoint signs its tool calls (Gemini's thought signatures) and
   * refuses a turn's next step without them: the turn's requests go through
   * a `fetch` that carries each signature from the answer to the replay.
   */
  thoughtSignatures?: true;
}

/**
 * The endpoint's settings with the turn's cache key in the body, as
 * `prompt_cache_key`, beside whatever else the endpoint puts there. OpenAI,
 * ChatGPT's backend and xAI all keep a prompt cache per server and send the
 * requests of one key to the same one; without it, a turn's steps and the
 * next turn land on servers that hold none of the prefix.
 */
function withCacheKey(
  settings: ResponsesModelSettings,
  cacheKey: string | undefined,
): ResponsesModelSettings {
  if (!cacheKey) return settings;
  return { ...settings, providerData: { ...settings.providerData, prompt_cache_key: cacheKey } };
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/**
 * What the SDK's provider is built with for an endpoint: the key and base
 * URL, or a client that fetches through `through` when the turn reads or
 * rewrites its requests; and Chat Completions in place of the Responses API
 * when the endpoint serves only that.
 */
async function providerOptions(
  apiKey: string,
  endpoint: ResponsesEndpoint,
  through: FetchLike | undefined,
) {
  const baseURL = endpoint.baseUrl ? { baseURL: endpoint.baseUrl } : {};
  const mode = endpoint.chatCompletions ? { useResponses: false } : {};
  if (!through) return { apiKey, ...baseURL, ...mode };
  const { default: OpenAI } = await import('openai');
  return { openAIClient: new OpenAI({ apiKey, ...baseURL, fetch: through }), ...mode };
}

/** Provider `openai`, on the OpenAI Agents SDK over the Responses API. */
export class OpenAiBotEngine extends BotEngine {
  run(request: BotTurnRequest): AsyncIterable<BotEngineEvent> {
    const endpoint = this.endpoint(request);
    if (typeof endpoint === 'string') {
      return guardTurn(request, () => [failed(endpoint, 'credential')]);
    }
    return guardTurn(request, () => this.stream(request, endpoint));
  }

  /**
   * OpenAI's API, or the request's `baseUrl`; a string refuses the turn with
   * that reason, as a credential failure: what refuses is a sign-in that
   * lacks what it needs (ChatGPT's account).
   */
  protected endpoint(request: BotTurnRequest): ResponsesEndpoint | string {
    return { baseUrl: request.baseUrl, modelSettings: {} };
  }

  private async *stream(
    request: BotTurnRequest,
    endpoint: ResponsesEndpoint,
  ): AsyncGenerator<BotEngineEvent> {
    // Loaded on the first turn, so importing the package starts nothing.
    const sdk = await import('@openai/agents');
    const failedCalls = new Set<string>();
    const made = new ToolCallData();
    const translator = new OpenAiEventTranslator((callId) => failedCalls.has(callId), made);

    // An endpoint that reports the plan's windows is fetched through a
    // recorder that reads each answer's headers on the way past.
    const limits = endpoint.reportsPlanLimits ? new CodexLimitsRecorder() : null;
    const through =
      limits?.fetch ?? (endpoint.thoughtSignatures ? new ThoughtSignatures().fetch : undefined);
    const modelProvider = new sdk.OpenAIProvider(
      await providerOptions(request.apiKey, endpoint, through),
    );
    // Tracing would export the turn to OpenAI's trace store under a key read
    // from the environment; a bot's turn is recorded by Oppenheimer.
    const runner = new sdk.Runner({ modelProvider, tracingDisabled: true });
    const agent = new sdk.Agent({
      name: 'bot',
      instructions: request.systemPrompt,
      model: request.model,
      tools: request.tools.map((tool) =>
        sdk.tool({
          name: tool.name,
          description: tool.description,
          parameters: toolParameters(tool.inputSchema),
          strict: false,
          execute: async (input, _context, details) => {
            const callId = details?.toolCall?.callId;
            const result = await runTool(tool, input, {
              signal: request.signal,
              apiKey: request.apiKey,
              guard: made.loops,
              ...(callId ? { callId } : {}),
            });
            if (result.isError && callId) failedCalls.add(callId);
            made.record(callId, result.data);
            const text = await deliverSteers(
              result.content,
              { steering: request.steering, signal: request.signal, callId },
              made,
            );
            // Chat Completions takes a tool's output as text alone.
            if (!result.images?.length || endpoint.chatCompletions) return text;
            // Words first, then what the tool shows: the Responses API takes
            // a function's output as parts. A data URL, as the turn's own
            // images are sent, which is also what compaction counts as one.
            return [
              { type: 'text' as const, text },
              ...result.images.map((image) => ({
                type: 'image' as const,
                image: `data:${image.mimeType};base64,${image.data}`,
              })),
            ];
          },
        }),
      ),
      modelSettings: {
        ...(request.effort ? { reasoning: { effort: request.effort } } : {}),
        ...withCacheKey(
          endpoint.modelSettings,
          endpoint.chatCompletions ? undefined : request.cacheKey,
        ),
      },
    });
    const compactor =
      request.compaction === false
        ? null
        : new TurnCompactor<AgentInputItem>(
            compactionThreshold(request.contextWindow),
            request.history.length,
            (message) =>
              this.completeWithUsage({
                provider: request.provider,
                apiKey: request.apiKey,
                ...(request.accountId ? { accountId: request.accountId } : {}),
                ...(request.baseUrl ? { baseUrl: request.baseUrl } : {}),
                model: request.model,
                effort: 'low',
                ...(request.cacheKey ? { cacheKey: request.cacheKey } : {}),
                systemPrompt: 'You write the context summary an agent carries on from.',
                message,
                signal: request.signal,
              }),
          );
    const run: OpenAiRun = await runner.run(agent, inputItems(request), {
      stream: true,
      signal: request.signal,
      maxTurns: request.maxSteps ?? null,
      ...(compactor
        ? {
            callModelInputFilter: ({ modelData }) => compactor.filter(modelData),
          }
        : {}),
    });

    let error: unknown;
    try {
      for await (const event of run) {
        yield* translator.translate(event);
        if (compactor) yield* compactor.take();
      }
      if (compactor) yield* compactor.take();
      await run.completed;
      error = run.error;
    } catch (thrown) {
      error = thrown;
    }
    yield* translator.finish(error, limits?.latest ?? null);
  }
}
