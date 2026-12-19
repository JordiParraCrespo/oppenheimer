/**
 * A WhatsApp number on a host of its own, for the live eval's guest task: a
 * second host on the link, paired like any runner, that holds an imaginary
 * linked device. It plays WhatsApp's side of
 * `packages/shared/src/protocol/whatsapp.ts`, as `e2e/support/whatsapp-runner.ts`
 * does for the e2e suite: it reports the number connected when asked to link
 * it, answers every `whatsapp.send` with `whatsapp.sent`, keeps every send,
 * and hands over messages as a host's outbox would. The bot itself runs on
 * the eval's real runner; only the phone is played.
 */
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `+34600111222` → `34600111222@s.whatsapp.net`, the JID WhatsApp gives that number. */
export function jidOf(number) {
  return `${number.replace(/\D/g, '')}@s.whatsapp.net`;
}

/** A phone number nobody else's run will pick, as `+digits`. */
export function whatsappNumber() {
  return `+346${String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')}`;
}

function facts(hostname) {
  return {
    platform: 'debian',
    osVersion: '13',
    arch: 'amd64',
    hostname,
    user: 'phone',
    home: '/home/phone',
    root: false,
    tools: [
      { name: 'git', path: '/usr/bin/git', version: '2.51.0', required: true },
      { name: 'tmux', path: '/usr/bin/tmux', version: '3.5a', required: true },
    ],
    workspacePath: '/home/phone/oppenheimer-ai',
    diskFreeBytes: 53_687_091_200,
    runnerVersion: '0.9.0',
  };
}

function assertion(privateKey, hostId, audience) {
  const now = Math.floor(Date.now() / 1000);
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = part({ alg: 'EdDSA', typ: 'JWT' });
  const payload = part({
    iss: hostId,
    sub: hostId,
    aud: audience,
    jti: createHash('sha256').update(`${hostId}:${Math.random()}`).digest('hex').slice(0, 32),
    iat: now,
    exp: now + 300,
  });
  const signature = sign(null, Buffer.from(`${header}.${payload}`), privateKey);
  return `${header}.${payload}.${signature.toString('base64url')}`;
}

export class WhatsappPhone {
  frames = [];
  number = whatsappNumber();
  phone = jidOf(this.number);

  /**
   * Pair a host for the signed-in workspace (`call` is the eval's API call)
   * with a pairing token, and hold its link.
   */
  static async pair(api, call, name) {
    const pairing = await call('POST', '/api/v1/hosts/pairing', { name });
    const token = /OPPENHEIMER_REGISTRATION_TOKEN=(\S+)/.exec(pairing.installCommand)[1];
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(12);
    const res = await fetch(`${api}/api/v1/hosts/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token,
        name,
        publicKey: raw.toString('base64'),
        facts: facts(`${name}.local`),
      }),
    });
    if (res.status !== 201)
      throw new Error(`register the phone's host: ${res.status} ${await res.text()}`);
    const { hostId } = await res.json();
    const phone = new WhatsappPhone();
    phone.hostId = hostId;
    await phone.dial(api, privateKey, name);
    return phone;
  }

  async dial(api, privateKey, name) {
    const socket = new WebSocket(`${api.replace(/^http/, 'ws')}/api/v1/relay/runner`, {
      headers: { authorization: `Bearer ${assertion(privateKey, this.hostId, api)}` },
    });
    this.socket = socket;
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      const frame = JSON.parse(event.data);
      this.frames.push(frame);
      this.answer(frame);
    });
    await new Promise((ok, fail) => {
      socket.addEventListener('open', () => ok(), { once: true });
      socket.addEventListener('error', () => fail(new Error('the phone host’s link was refused')), {
        once: true,
      });
    });
    const host = facts(`${name}.local`);
    this.send({
      type: 'hello',
      runnerVersion: host.runnerVersion,
      protocol: { min: 1, max: 1 },
      runId: randomUUID(),
      host,
      sessions: [],
      capabilities: ['whatsapp'],
    });
    this.state('unlinked');
  }

  close() {
    this.socket?.close(1000, 'eval over');
  }

  send(frame) {
    this.socket.send(JSON.stringify(frame));
  }

  state(state) {
    this.send({
      type: 'whatsapp.state',
      state,
      ...(state === 'connected' ? { phone: this.phone, name: 'Eval spare' } : {}),
    });
  }

  answer(frame) {
    if (frame.type === 'whatsapp.link') this.state('connected');
    else if (frame.type === 'whatsapp.unlink') this.state('unlinked');
    else if (frame.type === 'whatsapp.send') {
      this.send({
        type: 'whatsapp.sent',
        commandId: frame.commandId,
        id: `3EB0${randomBytes(8).toString('hex').toUpperCase()}`,
        sentAt: new Date().toISOString(),
      });
    }
  }

  /** A message from `from` (a JID) in its direct chat with the number, handed over and acked. */
  async direct(from, text, senderName = 'Ada') {
    const id = `3EB0${randomBytes(8).toString('hex').toUpperCase()}`;
    const message = {
      key: `${from}:${id}`,
      id,
      chatId: from,
      chatKind: 'direct',
      chatName: senderName,
      senderId: from,
      senderName,
      fromMe: false,
      text,
      sentAt: new Date().toISOString(),
    };
    const from0 = this.frames.length;
    this.send({ type: 'whatsapp.messages', messages: [message] });
    for (let i = 0; i < 60; i++) {
      if (
        this.frames
          .slice(from0)
          .some((frame) => frame.type === 'whatsapp.ack' && frame.keys?.includes(message.key))
      )
        return message;
      await sleep(250);
    }
    throw new Error('the message was never acked');
  }

  /** Every `whatsapp.send` to a chat, in order. */
  sends(chatId) {
    return this.frames.filter((frame) => frame.type === 'whatsapp.send' && frame.chatId === chatId);
  }
}
