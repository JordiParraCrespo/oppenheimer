import type { ChatImageRef } from '@oppenheimer/shared/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blocksOf, shownImages } from '../chat-blocks';
import { SessionChat } from '../session-chat';
import type { ChatAskedImage } from '../session-chat-types';

const image = (index: number): ChatAskedImage => ({ id: `i${index}`, ref: { at: 10, index } });

/** A chat whose host is asked through `asked`, and follows it from the start. */
function connected() {
  const chat = new SessionChat();
  const asked: ChatImageRef[] = [];
  const release = chat.connect(() => {}, undefined, { askImage: (ref) => asked.push(ref) });
  chat.apply({ reset: true, history: 'end', entries: [] });
  return { chat, asked, release, images: chat.images };
}

const statusOf = (chat: SessionChat, index: number) =>
  chat.images.snapshot().get(`i${index}`)?.status;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('ChatImages', () => {
  it('asks for an image once, and keeps the preview that comes', () => {
    const { chat, asked, images } = connected();
    images.ask(image(0));
    images.ask(image(0));
    expect(asked).toEqual([{ at: 10, index: 0 }]);
    images.take({ at: 10, index: 0, data: 'AAAA' });
    images.ask(image(0));
    expect(asked).toHaveLength(1);
    expect(images.snapshot().get('i0')).toEqual({
      status: 'ready',
      src: 'data:image/jpeg;base64,AAAA',
    });
    // An answer that says there is none is not a failure to try again.
    images.ask(image(1));
    images.take({ at: 10, index: 1 });
    expect(statusOf(chat, 1)).toBe('missing');
  });

  it('has four on their way at once, and asks for the next as one lands or is given up on', () => {
    const { chat, asked, images } = connected();
    for (let index = 0; index < 6; index += 1) images.ask(image(index));
    expect(asked.map(({ index }) => index)).toEqual([0, 1, 2, 3]);
    images.take({ at: 10, index: 2, data: 'AAAA' });
    expect(asked.map(({ index }) => index)).toEqual([0, 1, 2, 3, 4]);

    vi.advanceTimersByTime(15_000);
    expect(statusOf(chat, 0)).toBe('failed');
    expect(asked.at(-1)).toEqual({ at: 10, index: 5 });
    images.retry(image(0));
    expect(statusOf(chat, 0)).toBe('loading');
    expect(asked.at(-1)).toEqual({ at: 10, index: 0 });
  });

  it('asks again, on the next attachment, for what the last one never answered', () => {
    // What breaks this: an image left breathing for ever by a reconnect, or
    // asked of a host that does not follow the conversation yet.
    const { chat, asked, images } = connected();
    images.ask(image(0));
    chat.apply({ reset: true, history: 'end', entries: [] });
    expect(asked).toEqual([image(0).ref, image(0).ref]);

    const early = new SessionChat();
    const heard: ChatImageRef[] = [];
    early.connect(() => {}, undefined, { askImage: (ref) => heard.push(ref) });
    early.images.ask(image(3));
    expect(heard).toEqual([]);
    early.apply({ reset: true, history: 'end', entries: [] });
    expect(heard).toEqual([image(3).ref]);
  });

  it('forgets what it waited for once its pane is gone, and keeps what came', () => {
    const { chat, images, release } = connected();
    images.ask(image(0));
    images.take({ at: 10, index: 0, data: 'AAAA' });
    images.ask(image(1));
    chat.detach();
    release();
    expect([...images.snapshot().keys()]).toEqual(['i0']);
    vi.advanceTimersByTime(60_000);
    expect(statusOf(chat, 1)).toBeUndefined();
  });

  it('keeps the hundred drawn last', () => {
    const { chat, images } = connected();
    for (let index = 0; index < 100; index += 1) {
      images.ask(image(index));
      images.take({ at: 10, index, data: 'AAAA' });
    }
    images.ask(image(0));
    images.ask(image(100));
    expect(images.snapshot().size).toBe(100);
    expect(statusOf(chat, 0)).toBe('ready');
    expect(statusOf(chat, 1)).toBeUndefined();
  });
});

it('reads where to ask for the images a line names, a subagent’s in its own transcript', () => {
  const { chat } = connected();
  const call = (id: string, name: string) => ({ type: 'tool_use', id, name, input: {} });
  const ref = { at: 512, index: 1 };
  const line = (type: string, uuid: string, content: unknown, more = {}) =>
    JSON.stringify({ type, uuid, message: { role: type, content }, ...more });
  const shot = (id: string) => [
    { type: 'tool_result', tool_use_id: id, content: '[image]', images: [{ ref }, {}] },
  ];
  const side = { isSidechain: true, agentId: 'a1' };
  chat.apply({
    entries: [
      line('user', 'u', [
        { type: 'image', ref: { at: 0, index: 0 } },
        { type: 'text', text: 'Hi' },
      ]),
      line('assistant', 'a', [call('1', 'Read'), call('2', 'Task')]),
      line('user', 'r', shot('1')),
      JSON.stringify({ type: 'oppenheimer.subagent', id: 'a1', parentToolUseId: '2' }),
      line('assistant', 'sa', [call('3', 'Read')], side),
      line('user', 'sr', shot('3'), side),
    ],
  });
  const turn = chat.snapshot().turns[0];
  if (!turn) throw new Error('no turn');
  expect(turn.prompt?.images).toEqual([
    { src: null, asked: { id: 'u::0:0', ref: { at: 0, index: 0 } } },
  ]);
  const calls = blocksOf(turn).flatMap((block) => ('calls' in block ? block.calls : []));
  expect(shownImages(calls[0]?.images ?? null)).toEqual([
    { src: null, asked: { id: 'r::512:1', ref } },
  ]);
  const step = calls[1]?.subagent?.steps[0];
  expect(step?.kind === 'tool' && shownImages(step.call.images)).toEqual([
    { src: null, asked: { id: 'sr:a1:512:1', ref: { ...ref, agentId: 'a1' } } },
  ]);
});
