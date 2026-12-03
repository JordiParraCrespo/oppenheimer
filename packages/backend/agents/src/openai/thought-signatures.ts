/**
 * What Gemini attaches to a tool call beside its name and arguments: an
 * `extra_content` object carrying the model's thought signature. Gemini 3
 * and later refuse the next step of a turn (400) when a function call of
 * that turn comes back without it. The Agents SDK's Chat Completions
 * stream keeps only a call's id, name and arguments, so the signature is
 * lost between the step that called the tool and the step that reads its
 * output.
 */
type ExtraContent = Record<string, unknown>;

type StreamedToolCall = { index?: number; id?: string; extra_content?: ExtraContent };
type SentToolCall = { id?: string; extra_content?: ExtraContent };
type SentMessage = { role?: string; tool_calls?: SentToolCall[] };

/**
 * One turn's thought signatures: a `fetch` that reads each tool call's
 * `extra_content` off the streamed answer by call id, and writes it back
 * onto the same call when a later request of the turn replays it. Only a
 * turn's own steps need it: earlier turns reach the model as text.
 */
export class ThoughtSignatures {
  private readonly byCallId = new Map<string, ExtraContent>();

  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const response = await fetch(input, this.withSignatures(init));
    if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
      return response;
    }
    return new Response(response.body.pipeThrough(this.reader()), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };

  /** The request with each replayed tool call's signature put back, when one was read. */
  private withSignatures(init: RequestInit | undefined): RequestInit | undefined {
    if (this.byCallId.size === 0 || typeof init?.body !== 'string') return init;
    let body: { messages?: SentMessage[] };
    try {
      body = JSON.parse(init.body);
    } catch {
      return init;
    }
    let changed = false;
    for (const message of body.messages ?? []) {
      if (message.role !== 'assistant') continue;
      for (const call of message.tool_calls ?? []) {
        const extra = call.id ? this.byCallId.get(call.id) : undefined;
        if (extra && !call.extra_content) {
          call.extra_content = extra;
          changed = true;
        }
      }
    }
    return changed ? { ...init, body: JSON.stringify(body) } : init;
  }

  /**
   * Passes the stream through untouched while reading its `data:` lines. A
   * call's id comes on its first delta; a signature on a later delta of the
   * same call is matched by the call's index within that answer.
   */
  private reader(): TransformStream<Uint8Array, Uint8Array> {
    const decoder = new TextDecoder();
    const idByIndex = new Map<number, string>();
    let pending = '';
    const readLine = (line: string) => {
      if (!line.startsWith('data:')) return;
      const data = line.slice('data:'.length).trim();
      if (!data || data === '[DONE]') return;
      let chunk: { choices?: { delta?: { tool_calls?: StreamedToolCall[] } }[] };
      try {
        chunk = JSON.parse(data);
      } catch {
        return;
      }
      for (const choice of chunk.choices ?? []) {
        for (const call of choice.delta?.tool_calls ?? []) {
          if (call.id && call.index !== undefined) idByIndex.set(call.index, call.id);
          const id = call.id ?? (call.index !== undefined ? idByIndex.get(call.index) : undefined);
          if (id && call.extra_content) this.byCallId.set(id, call.extra_content);
        }
      }
    };
    return new TransformStream({
      transform(bytes, controller) {
        controller.enqueue(bytes);
        pending += decoder.decode(bytes, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) readLine(line);
      },
      flush() {
        pending += decoder.decode();
        readLine(pending);
      },
    });
  }
}
