import type {
  ServerEvent,
  Transport,
  TransportRequest,
  TransportResponse,
} from '../transport/transport.js';
import { ModelError, type ModelErrorKind, providerDetail } from './model.errors.js';
import type {
  AssistantMessage,
  ModelEvent,
  Replay,
  StopReason,
  TextPart,
  ThinkingPart,
  ToolCallPart,
  Usage,
} from './model.types.js';

/** How a wire's stream ended, as its adapter read it. */
export type StreamEnd =
  | { reason: Exclude<StopReason, 'aborted' | 'error'> }
  | { reason: 'error'; error: ModelError };

/**
 * The assistant message as a stream builds it, and the event each step
 * emits. A tool call joins the message only once it is complete, so an
 * interrupted stream never hands the turn a call with half its arguments.
 */
export class MessageBuilder {
  private readonly parts: (TextPart | ThinkingPart | ToolCallPart)[] = [];
  private readonly open = new Map<string, { name: string; json: string }>();
  readonly usage: Usage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };

  text(text: string): ModelEvent {
    const last = this.parts.at(-1);
    if (last?.type === 'text') last.text += text;
    else this.parts.push({ type: 'text', text });
    return { type: 'text.delta', text };
  }

  thinking(text: string): ModelEvent {
    const last = this.parts.at(-1);
    if (last?.type === 'thinking' && !last.replay) last.text += text;
    else this.parts.push({ type: 'thinking', text });
    return { type: 'thinking.delta', text };
  }

  /** Closes the reasoning being written with what the provider wants back; a part of its own when none was written. */
  thinkingReplay(replay: Replay): void {
    const last = this.parts.at(-1);
    if (last?.type === 'thinking' && !last.replay) last.replay = replay;
    else this.parts.push({ type: 'thinking', text: '', replay });
  }

  toolStart(id: string, name: string): ModelEvent {
    this.open.set(id, { name, json: '' });
    return { type: 'tool_call.start', id, name };
  }

  toolDelta(id: string, json: string): ModelEvent | null {
    const call = this.open.get(id);
    if (!call) return null;
    call.json += json;
    return { type: 'tool_call.delta', id, json };
  }

  /** Ends a call with its arguments: the streamed ones, or `json` when the wire sends them whole at the end. */
  toolEnd(id: string, json?: string, replay?: Replay): ModelEvent | null {
    const call = this.open.get(id);
    if (!call) return null;
    this.open.delete(id);
    const parsed = parseToolInput(json ?? call.json);
    const part: ToolCallPart = {
      type: 'tool_call',
      id,
      name: call.name,
      ...parsed,
      ...(replay ? { replay } : {}),
    };
    this.parts.push(part);
    return { type: 'tool_call.end', call: part };
  }

  get toolCalls(): number {
    return this.parts.filter((part) => part.type === 'tool_call').length;
  }

  /** What arrived; a call still open (its arguments unfinished) is left out. */
  message(): AssistantMessage {
    return { role: 'assistant', content: this.parts.map((part) => ({ ...part })) };
  }
}

/** A tool call's arguments as the turn reads them: an object, or why they are not one. */
export function parseToolInput(json: string): Pick<ToolCallPart, 'input' | 'inputError'> {
  if (json.trim() === '') return { input: {} };
  try {
    const input: unknown = JSON.parse(json);
    if (input !== null && typeof input === 'object' && !Array.isArray(input)) return { input };
  } catch {
    // not JSON: falls through to the error below
  }
  return {
    input: {},
    inputError:
      'The arguments were not a JSON object. Call the tool again with a JSON object that matches its schema.',
  };
}

/** A JSON body, or null when it is not one. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** What a wire adapter supplies; `runModelStream` does the rest the same for every wire. */
export interface WireCall {
  provider: string;
  apiKey: string;
  transport: Transport;
  request: TransportRequest;
  /** Reads the events into `builder`, yielding what the turn sees, and says how the stream ended (null: it never said). */
  read(
    events: AsyncIterable<ServerEvent>,
    builder: MessageBuilder,
  ): AsyncGenerator<ModelEvent, StreamEnd | null>;
  /** The wire's error body (a JSON answer or a stream's error event) as a kind; null when it names none. */
  kindOfBody(
    body: unknown,
    status: number | null,
  ): { kind: ModelErrorKind; outOfCredit?: boolean } | null;
}

/**
 * One model call, whatever the wire: send, read, and end with exactly one
 * `done`, never a throw. An abort ends it as `aborted` with what had
 * arrived; anything else that stops it early is a `network` error.
 */
export async function* runModelStream(
  call: WireCall,
  signal: AbortSignal,
): AsyncGenerator<ModelEvent> {
  const builder = new MessageBuilder();
  const done = (reason: StopReason, error?: ModelError): ModelEvent => ({
    type: 'done',
    reason,
    message: builder.message(),
    usage: { ...builder.usage },
    ...(error ? { error: builder.toolCalls > 0 ? afterToolCall(error) : error } : {}),
  });
  const network = (what: string) =>
    new ModelError('network', call.provider, `${call.provider}: ${what}. Try again.`);

  if (signal.aborted) {
    yield done('aborted');
    return;
  }
  let response: TransportResponse;
  try {
    response = await call.transport.send(call.request, signal);
  } catch (error) {
    yield signal.aborted
      ? done('aborted')
      : done('error', network(`no answer (${messageOf(error)})`));
    return;
  }

  try {
    const streams = (response.header('content-type') ?? '').includes('text/event-stream');
    if (response.status < 200 || response.status >= 300 || !streams) {
      const text = await response.text();
      yield done('error', httpFailure(call, response, text));
      return;
    }
    const reader = call.read(response.events(), builder);
    let end: StreamEnd | null = null;
    let finished = false;
    try {
      for (;;) {
        const step = await reader.next();
        if (signal.aborted) {
          yield done('aborted');
          return;
        }
        if (step.done) {
          finished = true;
          end = step.value;
          break;
        }
        yield step.value;
      }
    } finally {
      // Stopped early (an abort, or a caller that stopped reading): closing
      // the reader cancels the response body, so the provider stops
      // generating tokens nobody reads.
      if (!finished) await reader.return(null).catch(() => undefined);
    }
    if (!end) yield done('error', network('the stream ended before the model finished'));
    else if (end.reason === 'error') yield done('error', end.error);
    else yield done(end.reason);
  } catch (error) {
    yield signal.aborted
      ? done('aborted')
      : done('error', network(`the stream broke off (${messageOf(error)})`));
  }
}

/** An answer that is not a stream, as one error of the list. */
function httpFailure(call: WireCall, response: TransportResponse, text: string): ModelError {
  const status = response.status;
  const body = parseJson(text);
  const detail = providerDetail(text || `HTTP ${status}`, call.apiKey);
  const named = call.kindOfBody(body, status);
  const kind: ModelErrorKind =
    status === 401 || status === 403 || KEY_REFUSED.test(text)
      ? 'auth'
      : (named?.kind ?? kindOfStatus(status, text));
  const outOfCredit = named?.outOfCredit ?? (status === 402 || OUT_OF_CREDIT.test(text));
  return new ModelError(kind, call.provider, `${call.provider} answered ${status}: ${detail}`, {
    status,
    outOfCredit: (kind === 'rate_limited' && outOfCredit) || undefined,
    resetAt: kind === 'rate_limited' ? resetAtOf(response) : null,
  });
}

/** What a status says when the body names nothing the adapter knows. */
export function kindOfStatus(status: number, text: string): ModelErrorKind {
  if (status === 429 || status === 402) return 'rate_limited';
  if (status === 401 || status === 403) return 'auth';
  if (status === 413 || TOO_LONG.test(text)) return 'context_too_long';
  if (status === 408) return 'network';
  if (status >= 500) return 'overloaded';
  return 'bad_request';
}

/** How the providers word a request past the model's window, where no code says it. */
export const TOO_LONG =
  /prompt is too long|context[_ ]length|context window|maximum context|exceed context limit|too many tokens|input token count|maximum number of tokens/i;

/**
 * How the providers word a refused key when the status does not say 401:
 * Gemini and xAI answer 400. Matched on the words about the key only, so a
 * message that merely mentions keys elsewhere does not read as one.
 */
export const KEY_REFUSED =
  /api key not valid|api key expired|incorrect api key|invalid api key|invalid x-api-key|didn't provide an api key|no api key provided/i;

/**
 * An account out of credit or quota, which waiting does not cure. Narrow on
 * purpose: a per-minute limit's message also says "quota" and links to
 * "billing", and reading that as out of credit would skip a wait that works.
 */
const OUT_OF_CREDIT =
  /insufficient_quota|credit balance is too low|prepayment credits are depleted|insufficient balance/i;

/** When a rate limit lifts, from `retry-after-ms` or `retry-after` (seconds or a date). */
export function resetAtOf(
  response: Pick<TransportResponse, 'header'>,
  now = Date.now(),
): Date | null {
  const ms = Number(response.header('retry-after-ms'));
  if (Number.isFinite(ms) && ms > 0) return new Date(now + ms);
  const after = response.header('retry-after');
  if (!after) return null;
  const seconds = Number(after);
  if (Number.isFinite(seconds) && seconds >= 0) return new Date(now + seconds * 1000);
  const date = Date.parse(after);
  return Number.isNaN(date) ? null : new Date(date);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The same error, marked as following a tool call the stream already handed out. */
function afterToolCall(error: ModelError): ModelError {
  if (error.afterToolCall) return error;
  return new ModelError(error.kind, error.provider, error.message, {
    status: error.status,
    resetAt: error.resetAt,
    outOfCredit: error.outOfCredit,
    afterToolCall: true,
  });
}
