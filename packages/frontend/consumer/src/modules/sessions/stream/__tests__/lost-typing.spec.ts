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

  // The end of a command without its middle is another command: `rm -rf .` and
  // an Enter, for `rm -rf ./build`.
  it('sends none of it when the host cannot say what became of the start', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('rm -rf ./build');
    first.drop(ATTACH_CLOSE_CODES.LINK_LOST);
    stream.send('\r');
    // The runner restarted: it may or may not have typed the first part.
    const second = await attach({ bytes: 0 });
    expect(second.typed()).toBe('');
    now += 1_000;
    stream.send('pwd\r');
    second.drop(1006);
    const third = await attach({ bytes: 2, resumed: true });
    expect(third.typed()).toBe('d\r');
  });

  // `echo one two` with the client dying at `one`: ` two` and Enter ran alone.
  it('sends nothing that goes on from typing it let go, until a pause', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('echo one');
    first.drop(ATTACH_CLOSE_CODES.REATTACH);
    const socket = await attach({ bytes: 0 });
    for (const key of ' two\r') {
      now += 400;
      stream.send(key);
      stream.send('\x1b[I');
    }
    expect(socket.typed().replaceAll('\x1b[I', '')).toBe('');
    now += 1_000;
    stream.send('ls\r');
    expect(socket.typed().replaceAll('\x1b[I', '')).toBe('ls\r');
  });

  // `rm -rf .`, the drop, `/build`, a wait for the terminal, Enter.
  it.each([
    ['nobody can account for', (stream: AttachSessionStream) => stream.send('/build')],
    [
      'let go after a long outage',
      (stream: AttachSessionStream) => {
        stream.send('/build');
        now += heldTypingMs;
      },
    ],
    [
      'typed for too long',
      (stream: AttachSessionStream) => {
        for (const key of '/build') {
          stream.send(key);
          now += 8_000;
        }
      },
    ],
    [
      'too long to keep',
      (stream: AttachSessionStream) => stream.send('a'.repeat(heldTypingBytes + 1)),
    ],
  ])('drops an Enter just after the terminal is back from typing %s', async (_, type) => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('rm -rf .');
    first.drop(ATTACH_CLOSE_CODES.REATTACH);
    now += 200;
    type(stream);
    now += 1_200;
    const socket = await attach({ bytes: 0 });
    now += 50;
    stream.send('\r');
    expect(socket.typed()).toBe('');
    stream.send('\x03');
    stream.send('ls');
    expect(socket.typed()).toBe('\x03ls');
  });

  it.each([
    ['before', '/build'],
    ['after', '/build'],
    ['before', ''],
    ['after', ''],
  ])(
    'drops an Enter %s the terminal is back from a second loss inside the pause, "%s" typed in it',
    async (when, inPause) => {
      const stream = terminal();
      const first = await attach({ bytes: 0 });
      stream.send('rm -rf .');
      first.drop(ATTACH_CLOSE_CODES.REATTACH);
      (await attach({ bytes: 0 })).drop(1006);
      now += 200;
      stream.send(inPause);
      now += 2_000;
      if (when === 'before') stream.send('\r');
      const socket = await attach({ bytes: 0, resumed: true });
      if (when === 'after') stream.send('\r');
      expect(socket.typed()).toBe('');
      now += 1_000;
      stream.send('ls');
      expect(socket.typed()).toBe('ls');
    },
  );

  it.each([
    ['knows it never came', { bytes: 0, resumed: true }],
    ['cannot say', { bytes: 0 }],
  ])('drops an Enter just after a long loss when the host %s', async (_, received) => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('/build');
    now += 5_000;
    first.drop(1006);
    now += heldTypingMs + 1;
    const socket = await attach(received);
    stream.send('\r');
    expect(socket.typed()).toBe('');
    now += 1_000;
    stream.send('ls');
    expect(socket.typed()).toBe('ls');
  });

  it('types at once after a loss long after the last key', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('ls\r');
    now += heldTypingMs + 1;
    first.drop(ATTACH_CLOSE_CODES.REATTACH);
    const socket = await attach({ bytes: 0 });
    stream.send('pwd');
    expect(socket.typed()).toBe('pwd');
  });

  it('sends none of it when its start was too long ago to be kept', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('rm -rf .');
    for (const key of '/build/tmp') {
      now += 4_000;
      stream.send(key);
    }
    first.drop(1006);
    stream.send('\r');
    expect((await attach({ bytes: 8, resumed: true })).typed()).toBe('');
  });

  it('sends what was typed to a restarted host that had everything', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('a');
    first.drop(1006);
    const second = await attach({ bytes: 1, resumed: true });
    second.drop(1006);
    stream.send('b');
    expect((await attach({ bytes: 0 })).typed()).toBe('b');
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

  it('keeps nothing over a drop for a host that does not count', async () => {
    const stream = terminal();
    const first = await attach(null);
    stream.send('a');
    first.drop(1006);
    stream.send('b');
    expect((await attach(null)).typed()).toBe('');
  });

  // The host still has the count from before, which these keys are not in.
  it('trusts no count from before an attachment that did not count', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('ab');
    first.drop(1006);
    const second = await attach(null);
    stream.send('cdef\r');
    second.drop(1006);
    const third = await attach({ bytes: 0 });
    expect(third.controls()[0]?.inputStream).not.toBe(first.controls()[0]?.inputStream);
    expect(third.typed()).toBe('');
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

  // An Enter forty seconds old ran, because a key was typed every ten.
  it('does not keep an old Enter for the keys typed after it', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('y\r');
    for (const key of '####') {
      now += 10_000;
      stream.send(key);
    }
    expect((await attach({ bytes: 0, resumed: true })).typed()).toBe('');
  });

  it('types all of what it began to type again, however old or long it gets meanwhile', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('rm -rf ./build');
    now += heldTypingMs - 1;
    stream.send('\r');
    elapse();
    await settle();
    const socket = sockets.at(-1) as ScriptedSocket;
    socket.open();
    socket.text({ type: 'attached', window: 0, input: true });
    socket.text({ type: 'input.received', bytes: 0, resumed: true });
    now += 2;
    const paste = 'a'.repeat(heldTypingBytes + 1);
    stream.send(paste);
    while (timers.length > 0) elapse();
    expect(socket.typed()).toBe(`rm -rf ./build\r${paste}`);
  });

  it('sends nothing after a paste it refused while typing the rest again', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('\x15');
    now += 60;
    stream.send('rm -rf .');
    elapse();
    await settle();
    const socket = sockets.at(-1) as ScriptedSocket;
    socket.open();
    socket.text({ type: 'attached', window: 0, input: true });
    socket.text({ type: 'input.received', bytes: 0, resumed: true });
    stream.send('a'.repeat(1024 * 1024 + 1));
    stream.send('\r');
    while (timers.length > 0) elapse();
    expect(socket.typed()).toBe('\x15rm -rf .');
    now += 1_000;
    stream.send('ls');
    expect(socket.typed()).toBe('\x15rm -rf .ls');
  });

  // `rm -rf .`, a paste too long to type, Enter: the paste alone was left out.
  it.each(['sent into the drop', 'typed while it was down'])(
    'sends nothing around a paste it refused, %s',
    async (when) => {
      const stream = terminal();
      const socket = await attach({ bytes: 0 });
      if (when === 'typed while it was down') socket.drop(1006);
      stream.send('rm -rf .');
      stream.send('a'.repeat(1024 * 1024 + 1));
      stream.send('\r');
      if (when === 'sent into the drop') socket.drop(1006);
      expect((await attach({ bytes: 0, resumed: true })).typed()).toBe('');
      now += 1_000;
      stream.send('ls');
      expect(sockets.at(-1)?.typed()).toBe('ls');
    },
  );

  it('sends nothing typed after a part it let go', async () => {
    const stream = terminal();
    (await attach({ bytes: 0 })).drop(1006);
    stream.send('rm -rf ./build');
    now += heldTypingMs + 1;
    stream.send('\r');
    expect((await attach({ bytes: 0, resumed: true })).typed()).toBe('');
  });

  it('types none of a paste the host could not take', async () => {
    const stream = terminal();
    const socket = await attach({ bytes: 0 });
    stream.send('a'.repeat(1024 * 1024 + 1));
    stream.send('b');
    expect(socket.typed()).toBe('b');
  });

  it('does not make a key younger by sending it again', async () => {
    const stream = terminal();
    let socket = await attach({ bytes: 0 });
    stream.send('y\r');
    for (const typed of ['y\r', '']) {
      socket.drop(1006);
      now += heldTypingMs - 10_000;
      socket = await attach({ bytes: 0, resumed: true });
      expect(socket.typed()).toBe(typed);
    }
  });

  // The relay closes a socket that sends more than 64 KB at once, and the paste
  // was then sent again, whole, for ever.
  it('sends a long paste in frames the relay takes, the first time and again', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    const paste = 'a'.repeat(70 * 1024);
    stream.send(paste);
    first.drop(1009);
    const second = await attach({ bytes: 0, resumed: true });
    for (const socket of [first, second]) {
      expect(socket.typed()).toBe(paste);
      const frames = socket.sent.filter((item) => typeof item !== 'string') as Uint8Array[];
      expect(Math.max(...frames.map((frame) => frame.byteLength))).toBeLessThanOrEqual(64 * 1024);
    }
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

  it('counts what the terminal says by itself, and does not send it again', async () => {
    const stream = terminal();
    const first = await attach({ bytes: 0 });
    stream.send('a');
    stream.send('\x1b[<0;10;10M');
    stream.send('b');
    first.drop(1006);
    expect((await attach({ bytes: 1, resumed: true })).typed()).toBe('b');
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
