import type { ServerEvent } from './transport.js';

/**
 * Server-sent events out of a byte stream, as the HTML standard parses them:
 * lines end in LF, CR or CRLF (a CRLF split across two chunks counts once),
 * `data:` lines of one event join with LF, a blank line ends the event, a
 * line starting with `:` is a comment, and an event with no data line is
 * dropped. Bytes are decoded as UTF-8 across chunk boundaries.
 */
export async function* parseServerEvents(
  chunks: AsyncIterable<Uint8Array>,
): AsyncGenerator<ServerEvent> {
  const decoder = new TextDecoder();
  let buffer = '';
  let lastWasCr = false;
  let event: string | null = null;
  let data: string[] = [];

  function* line(text: string): Generator<ServerEvent> {
    if (text === '') {
      if (data.length > 0) yield { event, data: data.join('\n') };
      event = null;
      data = [];
      return;
    }
    if (text.startsWith(':')) return;
    const colon = text.indexOf(':');
    const field = colon === -1 ? text : text.slice(0, colon);
    let value = colon === -1 ? '' : text.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') data.push(value);
    else if (field === 'event') event = value;
  }

  function* drain(text: string): Generator<ServerEvent> {
    buffer += text;
    let start = 0;
    for (let i = 0; i < buffer.length; i++) {
      const char = buffer[i];
      if (char === '\n' && lastWasCr && i === start) {
        start = i + 1;
        lastWasCr = false;
        continue;
      }
      if (char === '\n' || char === '\r') {
        yield* line(buffer.slice(start, i));
        lastWasCr = char === '\r';
        start = i + 1;
      } else {
        lastWasCr = false;
      }
    }
    buffer = buffer.slice(start);
  }

  for await (const chunk of chunks) yield* drain(decoder.decode(chunk, { stream: true }));
  yield* drain(decoder.decode());
  if (buffer !== '') yield* line(buffer);
  if (data.length > 0) yield { event, data: data.join('\n') };
}
