import { BotEntity } from '@oppenheimer/frontend-consumer';
import { botEntity } from '@oppenheimer/frontend-consumer/testing';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBotRowItem } from '../hooks/use-bot-row-item';
import { useBotUnread, useClearBotUnreadOnOpen } from '../hooks/use-bot-unread';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * A bot's sidebar row reads as a session's: one state, first match wins.
 * Waiting on you (a card pending, a failed turn unread) is the amber dot and
 * hides the shimmer; working shimmers the name; a reply you have not read, or
 * the reader's own unread mark, is the blue dot, which no working bot shows.
 * The mark is kept on this device and opening the chat takes it off.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const activity = vi.hoisted(() => ({ working: false, waiting: false, online: true }));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotWorking: () => activity.working,
  useBotWaitingOnYou: () => activity.waiting,
  useHosts: ({ select }: { select: (hosts: unknown[]) => boolean }) => ({
    data: select([{ id: 'h1', online: activity.online }]),
  }),
}));

afterEach(() => {
  activity.working = false;
  activity.waiting = false;
  activity.online = true;
  window.localStorage.clear();
});

function bot(unread: boolean, homeHostId: string | null = null): BotEntity {
  const at = new Date('2026-11-20T09:00:00Z');
  return botEntity({
    id: 'b1',
    name: 'Release Bot',
    description: 'Ships releases',
    createdAt: at,
    updatedAt: at,
    lastActivityAt: at,
    lastMessagePreview: 'Shipped.',
    unread,
    homeHostId,
  });
}

const state = (unread: boolean) => {
  const { result } = renderHook(() => useBotRowItem(bot(unread)));
  const { needsInput, working, unread: blue } = result.current;
  return { needsInput, working, unread: blue };
};

describe('a bot row’s state', () => {
  it('shows a reply you have not read as the blue dot, and nothing once read', () => {
    expect(state(true)).toEqual({ needsInput: false, working: false, unread: true });
    expect(state(false)).toEqual({ needsInput: false, working: false, unread: false });
  });

  it('shimmers while working and holds the blue dot until the bot stops', () => {
    activity.working = true;
    expect(state(true)).toEqual({ needsInput: false, working: true, unread: false });
  });

  it('shows waiting on you as the amber dot alone, over working and unread', () => {
    activity.working = true;
    activity.waiting = true;
    expect(state(true)).toEqual({ needsInput: true, working: false, unread: false });
  });

  it('keeps the reader’s own unread mark across a reload until the chat is opened', () => {
    const menu = renderHook(() => useBotUnread('b1'));
    act(() => menu.result.current.setUnread(true));
    menu.unmount();
    expect(state(false).unread).toBe(true);

    renderHook(() => useClearBotUnreadOnOpen('b1'));
    expect(state(false).unread).toBe(false);
  });

  it('keeps a mark made while the chat is open, until the reader comes back to it', () => {
    const chat = renderHook((id: string) => useClearBotUnreadOnOpen(id), { initialProps: 'b1' });
    const menu = renderHook(() => useBotUnread('b1'));
    act(() => menu.result.current.setUnread(true));
    chat.rerender('b1');
    expect(menu.result.current.unread).toBe(true);
    act(() => chat.rerender('b2'));
    act(() => chat.rerender('b1'));
    expect(menu.result.current.unread).toBe(false);
  });
});

/**
 * What the character in the row acts out: the same as the one beside the chat,
 * or the two contradict each other on one screen.
 */
describe('a bot row’s mood', () => {
  const mood = (homeHostId: string | null = 'h1') =>
    renderHook(() => useBotRowItem(bot(false, homeHostId))).result.current.mood;

  it('asks for you first, then works, then sleeps while its host is offline', () => {
    activity.online = false;
    expect(mood()).toBe('asleep');
    activity.working = true;
    expect(mood()).toBe('working');
    activity.waiting = true;
    expect(mood()).toBe('needs');
  });

  it('idles on a connected host, and with no host of its own', () => {
    expect(mood()).toBe('idle');
    activity.online = false;
    expect(mood(null)).toBe('idle');
  });
});
