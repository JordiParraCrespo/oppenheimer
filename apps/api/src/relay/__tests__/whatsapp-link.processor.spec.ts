import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { runnerLinkFake } from '../../links/__tests__/runner-link.spec-support';
import 'reflect-metadata';
import type { WhatsappInbound, WhatsappMessagesMessage } from '@oppenheimer/shared/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  WHATSAPP_CHATS_FRAMES_PER_MINUTE,
  WHATSAPP_INTAKE_PER_MINUTE,
  WHATSAPP_INTAKE_QUEUE_MAX,
  WhatsappLinkProcessor,
} from '../infrastructure/whatsapp-link.processor';

/**
 * A runner's WhatsApp intake is the frame it can make the database grow
 * with, so it is bounded per link: stored one frame at a time, in order, with
 * a short backlog and a rate per minute. A frame past either is neither
 * stored nor acked, so the runner, which keeps it, offers it again later.
 * What intake stores is the module's specs.
 */

function frame(count: number, from = 0): WhatsappMessagesMessage {
  const messages: WhatsappInbound[] = Array.from({ length: count }, (_, index) => ({
    key: `chat/${from + index}`,
    id: `${from + index}`,
    chatId: '34600333444@s.whatsapp.net',
    chatKind: 'direct',
    senderId: '34600333444@s.whatsapp.net',
    fromMe: false,
    text: 'hi',
    sentAt: '2026-10-30T10:00:00Z',
  }));
  return { type: 'whatsapp.messages', messages };
}

/** The monotonic clock, moved by hand: how long passed, whatever time the host says it is. */
function monotonicClock() {
  let at = 5_000;
  vi.spyOn(performance, 'now').mockImplementation(() => at);
  return {
    advance: (ms: number) => {
      at += ms;
    },
  };
}

function harness() {
  const release: Array<() => void> = [];
  const execute = vi.fn(
    (command: { messages: WhatsappInbound[] }) =>
      new Promise<string[]>((resolve) =>
        release.push(() => resolve(command.messages.map((m) => m.key))),
      ),
  );
  const link = runnerLinkFake({ hostId: 'host-1', send: vi.fn().mockReturnValue(true) });
  const clock = monotonicClock();
  const processor = new WhatsappLinkProcessor(commandBusFake(execute));
  return { clock, execute, link, processor, release };
}

describe('WhatsappLinkProcessor', () => {
  afterEach(() => vi.restoreAllMocks());

  it('stores one frame at a time, in order, and acks each once stored', async () => {
    const { execute, link, processor, release } = harness();
    const first = processor.onMessages(link, frame(1, 0));
    const second = processor.onMessages(link, frame(1, 1));
    await Promise.resolve();
    expect(execute).toHaveBeenCalledTimes(1);

    release.shift()?.();
    await first;
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
    release.shift()?.();
    await second;

    expect(vi.mocked(link.send).mock.calls.map(([sent]) => sent)).toEqual([
      { type: 'whatsapp.ack', keys: ['chat/0'] },
      { type: 'whatsapp.ack', keys: ['chat/1'] },
    ]);
  });

  // Breaks if a reconnect's waiting owner message is classified before the
  // owner's move to another phone that came ahead of it is recorded.
  it('records a move to another phone before the messages that came after it', async () => {
    const order: string[] = [];
    let releaseMove: () => void = () => {};
    const execute = vi.fn((command: { changes?: unknown; messages?: WhatsappInbound[] }) => {
      if (command.changes) {
        return new Promise<void>((resolve) => {
          releaseMove = () => {
            order.push('move');
            resolve();
          };
        });
      }
      order.push('messages');
      return Promise.resolve((command.messages ?? []).map((m) => m.key));
    });
    const link = runnerLinkFake({ hostId: 'host-1', send: () => true });
    const processor = new WhatsappLinkProcessor(commandBusFake(execute));
    const moved = processor.onIdentities(link, {
      type: 'whatsapp.identities',
      changes: [{ phone: '34600999888@s.whatsapp.net', at: '2026-11-29T00:00:00Z' }],
    });
    const stored = processor.onMessages(link, frame(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(order).toEqual([]);
    releaseMove();
    await moved;
    await stored;
    expect(order).toEqual(['move', 'messages']);
  });

  it('drops a frame past the backlog, unacked', async () => {
    const { execute, link, processor } = harness();
    for (let index = 0; index < WHATSAPP_INTAKE_QUEUE_MAX + 1; index += 1) {
      void processor.onMessages(link, frame(1, index));
    }
    await Promise.resolve();
    expect(execute).toHaveBeenCalledTimes(1);
    await processor.onMessages(link, frame(1, 99));
    expect(link.send).not.toHaveBeenCalled();
  });

  it('drops a frame past the minute’s allowance, and takes it once the minute has passed', async () => {
    const { clock, execute, link, processor, release } = harness();
    const full = WHATSAPP_INTAKE_PER_MINUTE / 50;
    for (let index = 0; index < full; index += 1) {
      const stored = processor.onMessages(link, frame(50, index * 50));
      await vi.waitFor(() => expect(release.length).toBe(1));
      release.shift()?.();
      await stored;
    }
    clock.advance(59_999);
    await processor.onMessages(link, frame(1, 9_000));
    expect(execute).toHaveBeenCalledTimes(full);

    clock.advance(1);
    const later = processor.onMessages(link, frame(1, 9_001));
    await vi.waitFor(() => expect(release.length).toBe(1));
    release.shift()?.();
    await later;
    expect(execute).toHaveBeenCalledTimes(full + 1);
  });

  // Breaks if a runner that keeps reporting its chat list can make the
  // database write without bound, or a list is never taken again after a burst.
  it('records a chat list frame by frame, up to the minute’s allowance', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const link = runnerLinkFake({ hostId: 'host-1', send: () => true });
    const clock = monotonicClock();
    const processor = new WhatsappLinkProcessor(commandBusFake(execute));
    const list = {
      type: 'whatsapp.chats' as const,
      chats: [
        { chatId: '120363000000000001@g.us', chatKind: 'group' as const, chatName: 'Family' },
      ],
    };
    for (let index = 0; index <= WHATSAPP_CHATS_FRAMES_PER_MINUTE; index += 1) {
      await processor.onChats(link, list);
      clock.advance(1);
    }
    expect(execute).toHaveBeenCalledTimes(WHATSAPP_CHATS_FRAMES_PER_MINUTE);
    expect(execute.mock.calls[0]?.[0]).toMatchObject({ hostId: 'host-1', chats: list.chats });

    clock.advance(60_000);
    await processor.onChats(link, list);
    expect(execute).toHaveBeenCalledTimes(WHATSAPP_CHATS_FRAMES_PER_MINUTE + 1);
  });

  // Breaks if a runner that keeps reporting its identity list can make the
  // database write without bound, or a move is never recorded again after a burst.
  it('records an identity list up to the minute’s allowance, apart from the chat lists', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const link = runnerLinkFake({ hostId: 'host-1', send: () => true });
    const clock = monotonicClock();
    const processor = new WhatsappLinkProcessor(commandBusFake(execute));
    const list = {
      type: 'whatsapp.identities' as const,
      changes: [{ phone: '34600999888@s.whatsapp.net', at: '2026-11-29T00:00:00Z' }],
    };
    for (let index = 0; index <= WHATSAPP_CHATS_FRAMES_PER_MINUTE; index += 1) {
      await processor.onIdentities(link, list);
    }
    expect(execute).toHaveBeenCalledTimes(WHATSAPP_CHATS_FRAMES_PER_MINUTE);
    expect(execute.mock.calls[0]?.[0]).toMatchObject({ hostId: 'host-1', changes: list.changes });

    await processor.onChats(link, { type: 'whatsapp.chats', chats: [] });
    expect(execute).toHaveBeenCalledTimes(WHATSAPP_CHATS_FRAMES_PER_MINUTE + 1);

    clock.advance(60_000);
    await processor.onIdentities(link, list);
    expect(execute).toHaveBeenCalledTimes(WHATSAPP_CHATS_FRAMES_PER_MINUTE + 2);
  });
});
