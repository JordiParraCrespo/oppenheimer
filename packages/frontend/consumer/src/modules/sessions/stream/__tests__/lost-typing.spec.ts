import { ATTACH_CLOSE_CODES } from '@oppenheimer/shared/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONSUMER_CONFIG } from '../../../../config';
import { AttachSessionStream } from '../session-stream';
import { ScriptedSocket } from './scripted-socket';

/**
 * Keys typed as the connection dropped were gone: the ones already on their
 * way, and everything typed until the terminal was back. The host says how
 * much it has, and the stream sends the rest, once.
 */

const { heldTypingMs, heldTypingBytes } = CONSUMER_CONFIG.stream;

let sockets: ScriptedSocket[];
let timers: { fn: () => void; ms: number }[];
/** What each socket was sent, with the pauses between: one entry per frame. */
let pauses: number[];
let now: number;

async function settle() {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

function terminal() {
  const stream = new AttachSessionStream({
    issueTicket: async () => ({ ticket: 't', url: '/api/v1/relay/attach' }),
    apiBaseUrl: 'https://api.example.com',
    socketFactory: (url, protocols) => {
      const socket = new ScriptedSocket(url, protocols);
      sockets.push(socket);
      return socket;
    },
    schedule: (fn, ms) => {
      timers.push({ fn, ms });
      return () => {};
    },
  });
  stream.resize(80, 24);
  return stream;
}

/** Runs what waits: a redial, or the next key sent again. */
function elapse() {
  for (const { fn, ms } of timers.splice(0)) {
    pauses.push(ms);
    fn();
  }
}

/** The next socket opens and the host answers with what it has; `null` is a host that never says. */
async function attach(received: { bytes: number; resumed?: boolean } | null) {
  elapse();
  await settle();
  const socket = sockets.at(-1) as ScriptedSocket;
  socket.open();
  socket.text({ type: 'attached', window: 0, ...(received ? { input: true } : {}) });
  if (received) socket.text({ type: 'input.received', ...received });
  pauses = [];
  while (timers.length > 0) elapse();
  return socket;
}

beforeEach(() => {
  sockets = [];
  timers = [];
  pauses = [];
  now = 1_000_000;
  vi.stubGlobal('WebSocket', ScriptedSocket);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
});

describe('typing over a lost connection', () => {
  it('sends what was typed while it was down, after what never arrived', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('git pu');
    expect(first.typed()).toBe('git pu');
    // Two of the six never reached the host.
    first.drop(ATTACH_CLOSE_CODES.LINK_LOST);
    stream.send('sh\r');
    const second = await attach({ bytes: 4, resumed: true });
    expect(second.typed()).toBe('push\r');
  });

  it('types nothing twice when everything had arrived', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('y\r');
    first.drop(1006);
    const second = await attach({ bytes: 2, resumed: true });
    expect(second.typed()).toBe('');
  });

  it('keeps count over several drops', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('abc');
    first.drop(1006);
    const second = await attach({ bytes: 1, resumed: true });
    expect(second.typed()).toBe('bc');
    stream.send('def');
    second.drop(1006);
    const third = await attach({ bytes: 4, resumed: true });
    expect(third.typed()).toBe('ef');
  });

  it('lets go of what was sent when the host cannot say, and sends the rest', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('rm a\r');
    first.drop(ATTACH_CLOSE_CODES.LINK_LOST);
    stream.send('ls\r');
    // The runner restarted: it may or may not have typed the first line.
    const second = await attach({ bytes: 0 });
    expect(second.typed()).toBe('ls\r');
    stream.send('pwd\r');
    second.drop(1006);
    const third = await attach({ bytes: 3, resumed: true });
    expect(third.typed()).toBe('pwd\r');
  });

  it('waits for the host to say what it has before a new key goes out', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('a');
    first.drop(1006);
    elapse();
    await settle();
    const second = sockets.at(-1) as ScriptedSocket;
    second.open();
    second.text({ type: 'attached', window: 0, input: true });
    stream.send('b');
    expect(second.typed()).toBe('');
    second.text({ type: 'input.received', bytes: 0, resumed: true });
    expect(second.typed()).toBe('ab');
  });

  it('sends what was typed while it was down to a host that does not count', async () => {
    const stream = terminal();
    const first = await attach(null);
    stream.send('a');
    first.drop(1006);
    stream.send('b');
    expect((await attach(null)).typed()).toBe('b');
  });

  it('names the same stream on every attachment', async () => {
    terminal();
    const first = await attach({ bytes: 0 });
    first.drop(1006);
    const second = await attach({ bytes: 0, resumed: true });
    const [a] = first.controls();
    const [b] = second.controls();
    expect(a?.inputStream).toMatch(/^[0-9a-f-]{36}$/);
    expect(b?.inputStream).toBe(a?.inputStream);
  });

  it('drops typing too old to be meant for what is on the screen now', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('y\r');
    now += heldTypingMs + 1;
    expect((await attach({ bytes: 0, resumed: true })).typed()).toBe('');
  });

  it('keeps a long burst whole, and only the last one after a pause', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('old');
    now += heldTypingMs + 1;
    for (const key of 'echo') {
      stream.send(key);
      now += heldTypingMs - 1;
    }
    expect((await attach({ bytes: 0, resumed: true })).typed()).toBe('echo');
  });

  it('sends no part of a paste too long to keep', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('a'.repeat(heldTypingBytes));
    stream.send('b');
    stream.send('c');
    expect((await attach({ bytes: 0, resumed: true })).typed()).toBe('');
  });

  it('does not replay what the terminal says by itself', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('\x1b[I');
    stream.send('\x1b[<64;10;10M');
    stream.send('é');
    expect((await attach({ bytes: 0, resumed: true })).typed()).toBe('é');
  });

  it('keeps the pause before an Enter, which an agent takes for a paste’s line without it', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('fix the test');
    now += 60;
    stream.send('\r');
    now += 5_000;
    stream.send('and');
    now += 90;
    stream.send(' lint');
    const socket = await attach({ bytes: 0, resumed: true });
    const frames = socket.sent.filter((item) => typeof item !== 'string');
    expect(frames.map((frame) => new TextDecoder().decode(frame))).toEqual([
      'fix the test',
      '\r',
      'and lint',
    ]);
    expect(pauses).toEqual([60, 150]);
  });

  it('keeps what it had not sent again yet when the connection drops once more', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('ls');
    now += 60;
    stream.send('\r');
    elapse();
    await settle();
    const second = sockets.at(-1) as ScriptedSocket;
    second.open();
    second.text({ type: 'attached', window: 0, input: true });
    second.text({ type: 'input.received', bytes: 0, resumed: true });
    expect(second.typed()).toBe('ls');
    stream.send('pwd');
    second.drop(1006);
    timers.shift();
    const third = await attach({ bytes: 2, resumed: true });
    expect(third.typed()).toBe('\rpwd');
  });

  it('sends a long line in few frames', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    for (let i = 0; i < 500; i += 1) stream.send('x');
    const socket = await attach({ bytes: 0, resumed: true });
    expect(socket.sent.filter((item) => typeof item !== 'string')).toHaveLength(1);
    expect(socket.typed()).toBe('x'.repeat(500));
  });
});
