import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { replayBotChat } from './replay/bot-chat-replay';

/**
 * Your messages to a bot in the chat's margin. What breaks this: an event
 * that opened a turn given a mark as if you had sent it, a message you
 * steered in left without one, a card that shows the bot's "On it" instead of
 * its answer or another message's, or a message that is only an image with no
 * name, or no mark in ink while another bot's message is what the reader is on.
 */
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children?: ReactNode }) => <a href="/">{children}</a>,
}));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  Element.prototype.scrollTo ??= () => {};
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AT = '2026-10-30T09:00:00.000Z';

const turn = (id: string, status = 'completed') => ({
  id,
  status,
  provider: 'anthropic',
  model: 'replay-model',
  error: null,
  failure: null,
  inputTokens: 10,
  outputTokens: 10,
  contextTokens: null,
  contextWindow: null,
  planLimits: null,
  cancelRequested: false,
  createdAt: AT,
  startedAt: AT,
  endedAt: status === 'completed' ? AT : null,
});

let sent = 0;
const line = (turnId: string, role: string, content: string, more: object = {}) => {
  sent += 1;
  return {
    id: `m${sent}`,
    turnId,
    role,
    content,
    steps: [],
    event: null,
    attachments: [],
    createdAt: AT,
    ...more,
  };
};

const open = (turns: object[], messages: object[]) =>
  replayBotChat({
    botId: 'b1',
    frames: [
      { type: 'read', conversation: { messageCount: messages.length, turns, messages } },
      { type: 'ready' },
    ],
  });

const strip = () => screen.getByRole('navigation', { name: 'common.chat.navigator.label' });
const marks = () => within(strip()).getAllByRole('button');
const names = () => marks().map((mark) => mark.getAttribute('aria-label'));
const cardOf = (at: number) => {
  fireEvent.pointerEnter(marks()[at]);
  return document.querySelector('[data-slot="chat-navigator-card"]')?.textContent;
};

describe('BotChatNavigator', () => {
  it('marks what you sent, steered in or not, and previews the answer to each', async () => {
    await open(
      [turn('t1'), turn('t2')],
      [
        line('t1', 'user', 'Merge the PRs\nall of them'),
        line('t1', 'assistant', 'On it.'),
        line('t1', 'assistant', 'I merged **one**.'),
        line('t1', 'user', 'And the docs?'),
        line('t1', 'assistant', 'Merged too.'),
        line('t2', 'user', 'Thanks'),
      ],
    );
    expect(names()).toEqual(['Merge the PRs', 'And the docs?', 'Thanks']);
    expect(marks()[2].getAttribute('aria-current')).toBe('location');
    expect(cardOf(0)).toBe('Merge the PRsI merged one.');
    expect(cardOf(1)).toBe('And the docs?Merged too.');
    expect(cardOf(2)).toBe('Thanks');
  });

  it('previews the turn’s answer when you steered in before the bot had spoken', async () => {
    await open(
      [turn('t1')],
      [
        line('t1', 'user', 'Merge the PRs'),
        line('t1', 'activity', '', {
          steps: [{ callId: 'c1', name: 'list_prs', input: {}, output: 'ok', isError: false }],
        }),
        line('t1', 'user', 'Only mine'),
        line('t1', 'assistant', 'Merged yours.'),
      ],
    );
    expect(cardOf(0)).toBe('Merge the PRsMerged yours.');
    expect(cardOf(1)).toBe('Only mineMerged yours.');
  });

  it('says a message is being worked on until the bot says something', async () => {
    await open(
      [turn('t1'), turn('t2', 'running')],
      [
        line('t1', 'user', 'Hello'),
        line('t1', 'assistant', 'Hi.'),
        line('t2', 'user', 'Merge the PRs'),
      ],
    );
    expect(cardOf(1)).toBe('Merge the PRscommon.chat.navigator.working');
  });

  it('gives no mark to an event, so one message of yours among them has no strip', async () => {
    const event = {
      kind: 'approval',
      outcome: 'approved',
      stage: 'started',
      approvalId: 'a1',
      tool: 'sessions_start',
      summary: 'Run the checklist',
    };
    await open(
      [turn('t1'), turn('t2')],
      [
        line('t1', 'user', 'Hello'),
        line('t1', 'assistant', 'Hi.'),
        line('t2', 'event', 'You approved: Run the checklist', { event }),
        line('t2', 'assistant', 'Running it.'),
      ],
    );
    expect(screen.getByText('Running it.')).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('stays on your message while the reader is on another bot’s', async () => {
    const event = {
      kind: 'bot_message',
      fromBotId: 'b2',
      fromBotName: 'Oppie',
      expectsReply: true,
    };
    const chat = await open(
      [turn('t1'), turn('t2'), turn('t3')],
      [
        line('t1', 'user', 'One'),
        line('t2', 'user', 'Two'),
        line('t3', 'event', 'From the other bot', { event }),
        line('t3', 'assistant', 'On it.'),
      ],
    );
    expect(chat.container.querySelector('[data-slot="bot-exchange"]')).toBeTruthy();
    const box = chat.container.querySelector<HTMLElement>('.overflow-y-auto');
    if (!box) throw new Error('the chat has no scroller');
    // Far from its end, with every message at the top line.
    Object.defineProperty(box, 'scrollHeight', { value: 9000 });
    Object.defineProperty(box, 'clientHeight', { value: 600 });
    act(() => {
      box.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
      box.scrollTop = 1000;
      box.dispatchEvent(new Event('scroll'));
      box.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }));
      box.scrollTop = 900;
      box.dispatchEvent(new Event('scroll'));
    });
    expect(screen.getByRole('button', { name: 'bots.chat.toLatest' })).toBeTruthy();
    expect(marks().map((mark) => mark.getAttribute('aria-current'))).toEqual([null, 'location']);
  });

  it('names a message that is only an image by the image', async () => {
    const attachments = [
      { id: 'f1', name: 'invoice.png', mediaType: 'image/png', size: 10, width: 1, height: 1 },
    ];
    await open(
      [turn('t1'), turn('t2')],
      [line('t1', 'user', 'Hello'), line('t2', 'user', '', { attachments })],
    );
    expect(names()).toEqual(['Hello', 'invoice.png']);
  });
});
