import { BotMessageEntity, BotTurnEntity } from '@oppenheimer/frontend-consumer';
import { dateFormatter } from '@oppenheimer/frontend-web';
import type { BotAttachment, BotTurnStatus } from '@oppenheimer/shared/schemas/bot';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotTurn } from '../bot-transcript/bot-turn';
import { ToolCallsShownContext } from '../hooks/use-tool-calls-shown';

/**
 * The bar that floats over each message of a bot's chat. What breaks this: a
 * bar that copies or reacts to another message than its own, one without its
 * time, a reaction that cannot be taken back, or a Retry that is missing,
 * doubled or pressed twice.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values?: { emoji?: string }) =>
      values?.emoji ? `${key} ${values.emoji}` : key,
    i18n: { resolvedLanguage: 'en' },
  }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const at = new Date('2026-11-10T08:05:00Z');
const time = dateFormatter('en', { timeStyle: 'short' }).format(at);
const QUICK = '👍';
const picture: BotAttachment = {
  id: 'p1',
  name: 'invoice.png',
  mimeType: 'image/png',
  sizeBytes: 1,
};

const message = (
  id: string,
  role: 'user' | 'assistant',
  content: string,
  {
    attachments = [],
    reaction = null,
    botReaction = null,
  }: { attachments?: BotAttachment[]; reaction?: string | null; botReaction?: string | null } = {},
) =>
  new BotMessageEntity(id, 't1', role, content, [], at, null, attachments, reaction, botReaction);

function draw({
  status = 'completed',
  tokens = 10,
  asked = [],
  answer = [],
  shown = false,
  ...props
}: {
  status?: BotTurnStatus;
  tokens?: number;
  asked?: BotMessageEntity[];
  answer?: BotMessageEntity[];
  shown?: boolean;
} & Partial<Pick<ComponentProps<typeof BotTurn>, 'onRetry' | 'onReact' | 'retrying' | 'images'>>) {
  const turn = new BotTurnEntity('t1', status, 'glm', 'glm-5', null, tokens, 0, false, at, at, at);
  render(
    <ToolCallsShownContext value={shown}>
      <BotTurn
        homeHostLink={<a href="/home-host" />}
        block={{ key: 't1', turnId: 't1', turn, asked, answer }}
        live={undefined}
        current
        subagents={{}}
        images={(attachments) => attachments.map(({ name }) => <i key={name}>{name}</i>)}
        {...props}
      />
    </ToolCallsShownContext>,
  );
}

const trail = () => document.querySelector('[data-slot="message-trail"]');
const bars = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="chat-action-bar"]')].map((bar) =>
    within(bar),
  );
const onlyBar = () => {
  const [bar, ...others] = bars();
  expect(others).toEqual([]);
  if (!bar) throw new Error('no bar');
  return bar;
};
const retries = () => screen.queryAllByRole('button', { name: 'bots.chat.retry' });
function clipboard() {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  return writeText;
}

describe('the bar over a message', () => {
  it('says when the bot said it and copies its words, with no blank edges', () => {
    const writeText = clipboard();
    draw({ answer: [message('m1', 'assistant', ' All set. \n')] });
    expect(onlyBar().getByText(time)).toBeTruthy();
    fireEvent.click(onlyBar().getByRole('button', { name: 'bots.chat.copyReply' }));
    expect(writeText).toHaveBeenCalledWith('All set.');
  });

  it('does the same over your own message, and reacts to that one', () => {
    const writeText = clipboard();
    const onReact = vi.fn();
    draw({ asked: [message('q1', 'user', 'And the second one?')], onReact });
    expect(onlyBar().getByText(time)).toBeTruthy();
    fireEvent.click(onlyBar().getByRole('button', { name: 'bots.chat.copyMessage' }));
    expect(writeText).toHaveBeenCalledWith('And the second one?');
    fireEvent.click(onlyBar().getByRole('button', { name: 'common.chat.emoji.react' }));
    fireEvent.click(screen.getByRole('button', { name: `common.chat.emoji.reactWith ${QUICK}` }));
    expect(onReact).toHaveBeenCalledWith('q1', QUICK);
  });

  it('copies a message you steered in, its words still drawn', () => {
    const writeText = clipboard();
    draw({ answer: [message('s1', 'user', 'Only the PDF')] });
    expect(screen.getByText('Only the PDF')).toBeTruthy();
    expect(onlyBar().getByText(time)).toBeTruthy();
    fireEvent.click(onlyBar().getByRole('button', { name: 'bots.chat.copyMessage' }));
    expect(writeText).toHaveBeenCalledWith('Only the PDF');
  });

  it('takes back the reaction you gave when you pick it again', () => {
    const onReact = vi.fn();
    draw({ answer: [message('m1', 'assistant', 'Done.', { reaction: QUICK })], onReact });
    fireEvent.click(onlyBar().getByRole('button', { name: 'common.chat.emoji.react' }));
    fireEvent.click(
      within(document.querySelector('[data-slot="chat-reaction-bar"]') as HTMLElement).getByRole(
        'button',
        { name: `common.chat.emoji.removeReaction ${QUICK}` },
      ),
    );
    expect(onReact).toHaveBeenCalledWith('m1', null);
  });

  it('offers no reaction where there is nobody to take it, and keeps copy', () => {
    draw({ answer: [message('m1', 'assistant', 'Done.')] });
    expect(onlyBar().queryByRole('button', { name: 'common.chat.emoji.react' })).toBeNull();
    expect(onlyBar().getByRole('button', { name: 'bots.chat.copyReply' })).toBeTruthy();
  });

  it('draws the bot’s reaction to your message beside yours', () => {
    draw({
      asked: [message('q1', 'user', 'Thanks', { reaction: QUICK, botReaction: '🎉' })],
      onReact: vi.fn(),
    });
    const pills = [...document.querySelectorAll('[data-slot="chat-reaction"]')];
    expect(pills.map((pill) => pill.textContent)).toEqual(['🎉', QUICK]);
  });

  it('draws an image the bot showed, and no bar over one with no words', () => {
    draw({ answer: [message('m1', 'assistant', '', { attachments: [picture] })] });
    expect(screen.getByText('invoice.png')).toBeTruthy();
    expect(bars()).toEqual([]);
    cleanup();
    draw({ answer: [message('m1', 'assistant', 'Here.', { attachments: [picture] })] });
    expect(screen.getByText('invoice.png')).toBeTruthy();
    expect(onlyBar()).toBeTruthy();
  });
});

describe('what is drawn of a message, beside its bar', () => {
  const pills = () =>
    [...document.querySelectorAll('[data-slot="chat-reaction"]')].map((pill) => pill.textContent);

  it('draws no empty words under an image, and no images under words', () => {
    draw({ answer: [message('m1', 'assistant', '', { attachments: [picture] })] });
    expect(document.querySelector('[data-slot="chat-reply"]')).toBeNull();
    cleanup();
    const images = vi.fn(() => null);
    draw({ answer: [message('m1', 'assistant', 'Done.')], images });
    expect(images).not.toHaveBeenCalled();
  });

  it('draws the image you sent without words, with nothing to copy', () => {
    draw({ asked: [message('q1', 'user', '', { attachments: [picture] })], onReact: vi.fn() });
    expect(screen.getByText('invoice.png')).toBeTruthy();
    expect(onlyBar().queryByRole('button', { name: 'bots.chat.copyMessage' })).toBeNull();
  });

  it('draws a reaction only where there is one, yours or the bot’s', () => {
    draw({
      asked: [message('q1', 'user', 'Thanks')],
      answer: [message('m1', 'assistant', 'Done.')],
      onReact: vi.fn(),
    });
    expect(pills()).toEqual([]);
    cleanup();
    draw({
      asked: [message('q1', 'user', 'Thanks', { botReaction: '🎉' })],
      answer: [message('m1', 'assistant', 'Done.', { reaction: QUICK })],
      onReact: vi.fn(),
    });
    expect(pills()).toEqual(['🎉', QUICK]);
    expect(screen.getByLabelText('bots.chat.botReacted 🎉')).toBeTruthy();
    cleanup();
    draw({ asked: [message('q1', 'user', 'Thanks', { reaction: QUICK })], onReact: vi.fn() });
    expect(pills()).toEqual([QUICK]);
  });

  it('offers no reaction on your message where there is nobody to take it', () => {
    draw({ asked: [message('q1', 'user', 'Thanks')] });
    expect(onlyBar().queryByRole('button', { name: 'common.chat.emoji.react' })).toBeNull();
  });
});

describe('Retry, once, wherever it stands', () => {
  const replied = [message('m1', 'assistant', 'Done.')];

  it.each([
    ['on the last words', { answer: replied }],
    ['under a stopped turn', { status: 'cancelled' as const, answer: replied }],
    ['under a turn whose work is shown', { answer: replied, shown: true }],
  ])('is offered once %s, and not while it is sending', (_where, turn) => {
    const onRetry = vi.fn();
    draw({ ...turn, onRetry });
    expect(retries()).toHaveLength(1);
    fireEvent.click(retries()[0] as HTMLElement);
    expect(onRetry).toHaveBeenCalledOnce();
    cleanup();
    draw({ ...turn, onRetry, retrying: true });
    expect(retries().map((button) => (button as HTMLButtonElement).disabled)).toEqual([true]);
  });

  it('is on the last words, not on a blank message after them, which has no bar', () => {
    const blank = message('m2', 'assistant', ' \n', { attachments: [picture] });
    draw({ answer: [...replied, blank], onRetry: vi.fn() });
    expect(onlyBar().getByRole('button', { name: 'bots.chat.retry' })).toBeTruthy();
    expect(retries()).toHaveLength(1);
  });

  it('is the failure’s own on a failed turn, in both views', () => {
    for (const shown of [false, true]) {
      draw({ status: 'failed', answer: replied, shown, onRetry: vi.fn() });
      expect(retries().filter((button) => button.dataset.slot === 'icon-button')).toEqual([]);
      cleanup();
    }
  });
});

describe('the line under a turn', () => {
  it('stands under a stopped turn, and waits for the pointer where it is Retry alone', () => {
    draw({ status: 'cancelled', onRetry: vi.fn() });
    expect(trail()?.classList.contains('opacity-0')).toBe(false);
    cleanup();
    draw({
      answer: [message('m1', 'assistant', '', { attachments: [picture] })],
      onRetry: vi.fn(),
    });
    expect(trail()?.classList.contains('opacity-0')).toBe(true);
  });

  it('is not drawn while the turn runs, or when it never reached its model', () => {
    draw({ status: 'running', answer: [message('m1', 'assistant', 'On it.')], shown: true });
    expect(trail()).toBeNull();
    cleanup();
    draw({ tokens: 0, shown: true });
    expect(trail()).toBeNull();
  });
});
