/**
 * The server-sent events parser against the byte splits a network makes:
 * a CRLF or a multi-byte character across two chunks, data on several
 * lines, comments, and a last event with no blank line after it. The
 * adapters' recorded streams run through it in `model-provider.contract.spec.ts`.
 */
import { describe, expect, it } from 'vitest';
import { parseServerEvents } from '../sse.js';

async function parse(...chunks: (string | Uint8Array)[]) {
  async function* bytes() {
    for (const chunk of chunks)
      yield typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
  }
  const events = [];
  for await (const event of parseServerEvents(bytes())) events.push(event);
  return events;
}

describe('parseServerEvents', () => {
  it('reads one event per blank line, with its name', async () => {
    expect(await parse('event: ping\ndata: {}\n\ndata: [DONE]\n\n')).toEqual([
      { event: 'ping', data: '{}' },
      { event: null, data: '[DONE]' },
    ]);
  });

  it('counts a CRLF split across two chunks as one line end, not an empty line', async () => {
    expect(await parse('data: a\r', '\ndata: b\r\n\r\n')).toEqual([{ event: null, data: 'a\nb' }]);
  });

  it('joins a multi-byte character split across chunks', async () => {
    const bytes = new TextEncoder().encode('data: 18°C 🌧\n\n');
    expect(await parse(bytes.subarray(0, 10), bytes.subarray(10, 17), bytes.subarray(17))).toEqual([
      { event: null, data: '18°C 🌧' },
    ]);
  });

  it('skips comments and events with no data', async () => {
    expect(await parse(': keep-alive\n\nevent: x\n\ndata: y\n\n')).toEqual([
      { event: null, data: 'y' },
    ]);
  });

  it('keeps a last event the server sent without the closing blank line', async () => {
    expect(await parse('data: last')).toEqual([{ event: null, data: 'last' }]);
  });
});
