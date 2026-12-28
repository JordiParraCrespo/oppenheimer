import type { BotMessageEntity } from '@oppenheimer/frontend-consumer';
import { botMessage, botStep } from '@oppenheimer/frontend-consumer/testing';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatEffects } from '../bot-transcript/hooks/use-chat-effects';

/**
 * The open chat plays what lands in it. What breaks this: an effect missed
 * because its message landed in the same millisecond as the read before it; a
 * chat whose first read brought nothing new never playing any; or an effect
 * left on screen after the chat moved to another bot or closed.
 */

const play = vi.hoisted(() => ({ started: [] as string[], stop: vi.fn() }));

vi.mock('../bot-transcript/lib/chat-effects', async (original) => ({
  ...(await original<object>()),
  playChatEffect: (effect: string) => {
    play.started.push(effect);
    return play.stop;
  },
}));

const NOW = Date.parse('2026-12-07T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  play.started = [];
  play.stop.mockReset();
});

const landed = (id: string, effect: string): BotMessageEntity =>
  botMessage({
    id,
    role: 'activity',
    createdAt: new Date(NOW),
    steps: [botStep({ callId: id, name: 'play_effect', input: { effect }, output: 'Played' })],
  });

const NONE: BotMessageEntity[] = [];
const open = (messages = NONE, fetching = false) =>
  renderHook(
    (chat: { botId: string; messages: BotMessageEntity[]; at: number; fetching: boolean }) =>
      useChatEffects(chat.botId, chat.messages, { at: chat.at, fetching: chat.fetching }),
    { initialProps: { botId: 'b1', messages, at: NOW, fetching } },
  );

describe('useChatEffects', () => {
  it('plays a call that lands in the same millisecond as the read before it', () => {
    const chat = open();
    chat.rerender({
      botId: 'b1',
      messages: [landed('m1', 'confetti')],
      at: NOW,
      fetching: false,
    });
    expect(play.started).toEqual(['confetti']);
  });

  it('counts a first read that brought nothing new, so the next call plays', () => {
    const chat = open(NONE, true);
    chat.rerender({ botId: 'b1', messages: NONE, at: NOW, fetching: false });
    chat.rerender({ botId: 'b1', messages: [landed('m1', 'snow')], at: NOW, fetching: false });
    expect(play.started).toEqual(['snow']);
  });

  it('stops what plays when the chat moves to another bot, and when it closes', () => {
    const chat = open();
    chat.rerender({ botId: 'b1', messages: [landed('m1', 'snow')], at: NOW, fetching: false });
    chat.rerender({ botId: 'b2', messages: NONE, at: NOW, fetching: false });
    expect(play.stop).toHaveBeenCalledOnce();

    chat.rerender({ botId: 'b2', messages: [landed('m2', 'bombs')], at: NOW, fetching: false });
    expect(play.started).toEqual(['snow', 'bombs']);
    chat.unmount();
    expect(play.stop).toHaveBeenCalledTimes(2);
  });
});
