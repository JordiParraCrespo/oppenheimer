import { ATTACH_CLOSE_CODES } from '@oppenheimer/shared/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attachSocketUrl } from '../attach-socket';
import { AttachSessionStream, type SessionStream, type StreamStatus } from '../session-stream';
import { ScriptedSocket } from './scripted-socket';

/**
 * The real transport against a scripted socket: the contract `use-terminal`
 * relies on (status first, bytes through, keystrokes out, dispose stops all)
 * plus what the wire decides — the viewport before the attach, a fresh ticket
 * per socket, the ladder on a drop and no ladder after a final refusal.
 */

interface Harness {
  stream: SessionStream;
  sockets: ScriptedSocket[];
  statuses: StreamStatus[];
  chunks: string[];
  ends: string[];
  tickets: ReturnType<typeof vi.fn>;
  timers: { fn: () => void; ms: number }[];
  flush(): Promise<void>;
}

function harness(
  overrides: { issueTicket?: () => Promise<{ ticket: string; url: string }> } = {},
): Harness {
  const sockets: ScriptedSocket[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  let minted = 0;
  const tickets = vi.fn(
    overrides.issueTicket ??
      (async () => {
        minted += 1;
        return { ticket: `t-${minted}`, url: '/api/v1/relay/attach' };
      }),
  );
  const stream = new AttachSessionStream({
    issueTicket: tickets,
    apiBaseUrl: 'https://api.example.com',
    socketFactory: (url, protocols) => {
      const socket = new ScriptedSocket(url, protocols);
      sockets.push(socket);
      return socket;
    },
    schedule: (fn, ms) => {
      const timer = { fn, ms };
      timers.push(timer);
      return () => timers.splice(timers.indexOf(timer), 1);
    },
  });
  const statuses: StreamStatus[] = [];
  const chunks: string[] = [];
  stream.onStatus((status) => statuses.push(status));
  const ends: string[] = [];
  stream.onEnd((reason) => ends.push(reason));
  stream.onData((chunk, consumed) => {
    chunks.push(new TextDecoder().decode(chunk as Uint8Array));
    consumed();
  });
  return {
    stream,
    sockets,
    statuses,
    chunks,
    ends,
    tickets,
    timers,
    // The ticket is awaited before the socket is made; two ticks settle it.
    flush: async () => {
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

beforeEach(() => {
  vi.stubGlobal('WebSocket', ScriptedSocket);
});

describe('attachSocketUrl', () => {
  it('puts the ticket path on the API origin with the socket scheme', () => {
    expect(attachSocketUrl('/api/v1/relay/attach', 'https://api.example.com')).toBe(
      'wss://api.example.com/api/v1/relay/attach',
    );
    expect(attachSocketUrl('/api/v1/relay/attach', 'http://localhost:3001')).toBe(
      'ws://localhost:3001/api/v1/relay/attach',
    );
  });
});

describe('AttachSessionStream', () => {
  it('mints a ticket, opens the socket with it as the subprotocol, and sends the viewport first', async () => {
    const h = harness();
    expect(h.statuses).toEqual(['connecting']);
    h.stream.resize(120, 40);
    await h.flush();
    expect(h.sockets).toHaveLength(1);
    const socket = h.sockets[0];
    expect(socket.url).toBe('wss://api.example.com/api/v1/relay/attach');
    expect(socket.protocols).toEqual(['t-1']);
    expect(socket.binaryType).toBe('arraybuffer');
    socket.open();
    // `chatTail`: this stream asks for a chat's older turns, so the host may
    // send the conversation tail first; without it, the whole history.
    // `chatImages`: and for its images, so the host may name them.
    expect(socket.controls()).toEqual([
      {
        type: 'resize',
        cols: 120,
        rows: 40,
        chatTail: true,
        chatImages: true,
        inputStream: expect.any(String),
      },
    ]);
  });

  it('credits only what the terminal consumed, and only once attached', async () => {
    const h = harness();
    await h.flush();
    const socket = h.sockets[0];
    socket.open();
    // Before attach: bytes are delivered but no credit leaves, whatever the terminal says.
    socket.bytes('early');
    expect(h.chunks).toEqual(['early']);
    expect(socket.controls()).not.toContainEqual(expect.objectContaining({ type: 'credit' }));
    socket.text({ type: 'attached', window: 0 });
    socket.bytes('later');
    expect(socket.controls()).toContainEqual({ type: 'credit', bytes: 5 });
  });

  it('asks the host for an image of the chat, and hands over its answer', async () => {
    const h = harness();
    await h.flush();
    const socket = h.sockets[0];
    socket.open();
    socket.text({ type: 'attached', window: 0 });
    const answers: unknown[] = [];
    h.stream.onChatImage?.((image) => answers.push(image));
    h.stream.askChatImage?.({ at: 64, index: 1, agentId: 'a1' });
    expect(socket.controls()).toContainEqual({
      type: 'chat.image',
      at: 64,
      index: 1,
      agentId: 'a1',
    });
    const answer = { type: 'chat.image.data', at: 64, index: 1, agentId: 'a1', data: 'aW1hZ2U=' };
    socket.text(answer);
    expect(answers).toEqual([answer]);
  });

  it('asks for a watcher’s scrollback only of a host that said it answers', async () => {
    // What breaks this: an ask sent to a host that predates it, which never
    // answers, so the console waits and then says the read failed.
    const h = harness();
    await h.flush();
    const socket = h.sockets[0];
    socket.open();
    socket.text({ type: 'attached', window: 0 });
    expect(h.stream.askHistory?.(5000)).toBe(false);
    expect(socket.controls()).not.toContainEqual(expect.objectContaining({ type: 'history.ask' }));

    socket.text({ type: 'attached', window: 0, history: true });
    expect(h.stream.askHistory?.(5000)).toBe(true);
    expect(socket.controls()).toContainEqual({ type: 'history.ask', lines: 5000 });
  });

  it('goes live on attached, delivers bytes, credits them, and sends keystrokes as bytes', async () => {
    const h = harness();
    await h.flush();
    const socket = h.sockets[0];
    socket.open();
    socket.text({ type: 'attached', window: 0 });
    expect(h.statuses).toEqual(['connecting', 'live']);

    socket.bytes('$ claude\r\n');
    expect(h.chunks).toEqual(['$ claude\r\n']);
    expect(socket.controls()).toContainEqual({ type: 'credit', bytes: 10 });

    h.stream.send('ls\r');
    const last = socket.sent.at(-1);
    // Bytes, not a string: the relay forwards a binary frame as keystrokes.
    expect(typeof last).not.toBe('string');
    expect(new TextDecoder().decode(last as Uint8Array)).toBe('ls\r');
  });

  it('holds keystrokes until attached, so nothing is typed at a pane that is not there', async () => {
    const h = harness();
    await h.flush();
    const socket = h.sockets[0];
    socket.open();
    h.stream.send('x');
    expect(socket.sent).toEqual([]);
  });

  it('reports offline on the hint and reconnects with a fresh ticket through the ladder', async () => {
    const h = harness();
    await h.flush();
    const first = h.sockets[0];
    first.open();
    first.text({ type: 'hint', kind: 'host_offline' });
    expect(h.statuses.at(-1)).toBe('offline');
    first.drop(ATTACH_CLOSE_CODES.HOST_OFFLINE);
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0].ms).toBeGreaterThanOrEqual(400);
    expect(h.timers[0].ms).toBeLessThanOrEqual(600);

    h.timers[0].fn();
    await h.flush();
    expect(h.tickets).toHaveBeenCalledTimes(2);
    expect(h.sockets).toHaveLength(2);
    expect(h.sockets[1].protocols).toEqual(['t-2']);
    h.sockets[1].open();
    h.sockets[1].text({ type: 'attached', window: 0 });
    expect(h.statuses.at(-1)).toBe('live');
  });

  it('drops frames from a socket that has since been replaced', async () => {
    const h = harness();
    await h.flush();
    const first = h.sockets[0];
    first.open();
    first.drop(ATTACH_CLOSE_CODES.LINK_LOST);
    h.timers[0].fn();
    await h.flush();
    // The old socket's late frame is from an older epoch.
    first.bytes('stale');
    expect(h.chunks).toEqual([]);
  });

  it('stops after a final refusal rather than redeeming tickets forever', async () => {
    const h = harness();
    await h.flush();
    const socket = h.sockets[0];
    socket.open();
    socket.text({ type: 'refused', code: 'SESS_003', detail: 'stopped' });
    socket.drop(ATTACH_CLOSE_CODES.REFUSED);
    expect(h.statuses.at(-1)).toBe('closed');
    expect(h.ends).toEqual(['refused']);
    expect(h.timers).toHaveLength(0);
    expect(h.tickets).toHaveBeenCalledTimes(1);
  });

  // A pane whose host gave up on one attachment stayed dead until a reload.
  it('attaches again when only the attachment ended, waiting longer while it keeps ending', async () => {
    const h = harness();
    await h.flush();
    const waits: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const socket = h.sockets.at(-1) as ScriptedSocket;
      socket.open();
      socket.text({ type: 'attached', window: 0 });
      socket.drop(ATTACH_CLOSE_CODES.REATTACH);
      const [retry] = h.timers.splice(0);
      waits.push(retry?.ms ?? -1);
      retry?.fn();
      await h.flush();
    }
    expect(h.ends).toEqual([]);
    expect(h.sockets).toHaveLength(5);
    for (const [i, wait] of waits.slice(1).entries()) expect(wait).toBeGreaterThan(waits[i] ?? 0);
  });

  it('ends with the reason the relay named on the socket, so a stop is not a ladder', async () => {
    const h = harness();
    await h.flush();
    const socket = h.sockets[0];
    socket.open();
    socket.text({ type: 'closed', reason: 'stopped' });
    socket.drop(ATTACH_CLOSE_CODES.SESSION_STOPPED);
    expect(h.ends).toEqual(['stopped']);
    expect(h.statuses.at(-1)).toBe('closed');
    expect(h.timers).toHaveLength(0);
  });

  it('mints again when the ticket did not resolve, rather than stranding the pane', async () => {
    // A ticket is single-use and short-lived, so a 4401 says the ticket was
    // stale or already spent — not that this person may not attach, which is
    // settled at the mint. Treated as final it left the terminal on
    // "Disconnected" with no alert and no Retry: a dead canvas until a reload.
    const h = harness();
    await h.flush();
    h.sockets[0].open();
    h.sockets[0].drop(ATTACH_CLOSE_CODES.UNAUTHORIZED);

    expect(h.ends).toEqual([]);
    expect(h.statuses.at(-1)).toBe('connecting');
    expect(h.timers).toHaveLength(1);

    h.timers[0].fn();
    await h.flush();
    expect(h.tickets).toHaveBeenCalledTimes(2);
    expect(h.sockets).toHaveLength(2);
    expect(h.sockets[1].protocols).toEqual(['t-2']);
  });

  it('retries when the API cannot be reached to mint a ticket, and never says offline', async () => {
    let calls = 0;
    const h = harness({
      issueTicket: async () => {
        calls += 1;
        if (calls === 1) throw new Error('network');
        return { ticket: 'late', url: '/api/v1/relay/attach' };
      },
    });
    await h.flush();
    expect(h.sockets).toHaveLength(0);
    expect(h.statuses).toEqual(['connecting']);
    h.timers[0].fn();
    await h.flush();
    expect(h.sockets[0].protocols).toEqual(['late']);
  });

  it('ends on a mint the API refused about this session, without a ladder', async () => {
    const h = harness({
      issueTicket: async () => {
        throw Object.assign(new Error('gone'), { status: 404 });
      },
    });
    await h.flush();
    expect(h.sockets).toHaveLength(0);
    expect(h.ends).toEqual(['missing']);
    expect(h.statuses.at(-1)).toBe('closed');
    expect(h.timers).toHaveLength(0);
  });

  it('dials at once on reconnectNow, cancelling the wait and restarting the ladder', async () => {
    const h = harness();
    await h.flush();
    for (let rung = 0; rung < 3; rung += 1) {
      h.sockets.at(-1)?.open();
      h.sockets.at(-1)?.drop(ATTACH_CLOSE_CODES.LINK_LOST);
      if (rung < 2) {
        h.timers[0].fn();
        h.timers.splice(0, 1);
        await h.flush();
      }
    }
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0].ms).toBeGreaterThanOrEqual(1_600);

    h.stream.reconnectNow();
    await h.flush();

    expect(h.timers).toHaveLength(0);
    expect(h.sockets).toHaveLength(4);
    h.sockets[3].drop(ATTACH_CLOSE_CODES.LINK_LOST);
    expect(h.timers[0].ms).toBeLessThanOrEqual(600);
  });

  // The host came back while a dial was on its way to be refused, and the
  // pane stayed blank for the ladder's next ten seconds or more.
  it('dials again soon when reconnectNow came while a dial that fails was in flight', async () => {
    const h = harness();
    await h.flush();
    for (let rung = 0; rung < 4; rung += 1) {
      h.sockets.at(-1)?.open();
      h.sockets.at(-1)?.drop(ATTACH_CLOSE_CODES.HOST_OFFLINE);
      h.timers[0].fn();
      h.timers.splice(0, 1);
      await h.flush();
    }
    h.stream.reconnectNow();
    h.sockets.at(-1)?.drop(ATTACH_CLOSE_CODES.HOST_OFFLINE);
    expect(h.timers[0].ms).toBeLessThanOrEqual(600);
  });

  it('dials nothing more on reconnectNow in flight, once live, and after an end', async () => {
    const h = harness();
    await h.flush();
    h.stream.reconnectNow();
    await h.flush();
    expect(h.tickets).toHaveBeenCalledTimes(1);

    const socket = h.sockets[0];
    socket.open();
    socket.text({ type: 'attached', window: 0 });
    h.stream.reconnectNow();
    await h.flush();
    expect(h.tickets).toHaveBeenCalledTimes(1);

    socket.text({ type: 'closed', reason: 'stopped' });
    socket.drop(ATTACH_CLOSE_CODES.SESSION_STOPPED);
    h.stream.reconnectNow();
    await h.flush();
    expect(h.tickets).toHaveBeenCalledTimes(1);
  });

  it('closes the socket, cancels the retry and reports closed on dispose', async () => {
    const h = harness();
    await h.flush();
    const socket = h.sockets[0];
    socket.open();
    socket.text({ type: 'attached', window: 0 });
    h.stream.dispose();
    expect(socket.closedWith).toEqual({ code: 1000, reason: 'terminal closed' });
    expect(h.statuses.at(-1)).toBe('closed');
    // Nothing after dispose: not a late frame, not a reconnect.
    socket.bytes('late');
    expect(h.chunks).toEqual([]);
    expect(h.timers).toHaveLength(0);
  });
});

describe('the chat view (0.7)', () => {
  it("hands the relay's transcript entries to the chat, and stops once disposed", async () => {
    const h = harness();
    await h.flush();
    const socket = h.sockets[0] as ScriptedSocket;
    socket.open();
    const batches: unknown[] = [];
    h.stream.onChat?.((batch) => batches.push(batch));
    socket.text({ type: 'chat', reset: true, entries: ['{"type":"user"}'] });
    socket.text({ type: 'chat', entries: [] });
    expect(batches).toEqual([
      { type: 'chat', reset: true, entries: ['{"type":"user"}'] },
      { type: 'chat', entries: [] },
    ]);
    // Nothing the chat reads ever reaches the terminal.
    expect(h.chunks).toEqual([]);
    h.stream.dispose();
    socket.text({ type: 'chat', entries: [] });
    expect(batches).toHaveLength(2);
  });
});
