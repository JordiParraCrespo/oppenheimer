import {
  BotMessageEntity,
  type BotToolStep,
  BotTurnEntity,
  type ChatTurnBlock,
} from '@oppenheimer/frontend-consumer';
import type { BotTurnStatus } from '@oppenheimer/shared/schemas/bot';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotTurn } from '../bot-transcript/bot-turn';
import { ToolCallsShownContext } from '../hooks/use-tool-calls-shown';

/**
 * A turn's trail while the chat hides its tool calls. What breaks this: a
 * finished turn that only ran tools still trailing its model and time, so
 * hiding them leaves a column of model names; or the hiding swallowing a
 * stopped turn's Stopped and Retry, or the newest turn's Retry, so the
 * reader has to show every call again to send it once more.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const at = new Date('2026-11-10T08:00:00Z');

const turn = (status: BotTurnStatus) =>
  new BotTurnEntity('t1', status, 'glm', 'glm-5', null, 10, 5, false, at, at, at);

const ranTools = new BotMessageEntity(
  'a1',
  't1',
  'activity',
  '',
  [
    {
      callId: 'c1',
      name: 'list_hosts',
      input: {},
      output: '[]',
      isError: false,
      sessionId: null,
      subagents: null,
      allowedBy: null,
      mailDraft: null,
      visual: null,
      rateLimit: null,
      outcome: null,
    },
  ],
  at,
);

function draw(
  status: BotTurnStatus,
  answer: BotMessageEntity[],
  onRetry?: () => void,
  onReact?: (messageId: string, emoji: string | null) => void,
) {
  const block: ChatTurnBlock = { key: 't1', turnId: 't1', turn: turn(status), asked: [], answer };
  render(
    <ToolCallsShownContext value={false}>
      <BotTurn
        homeHostLink={<a href="/home-host" />}
        block={block}
        live={undefined}
        current
        subagents={{}}
        images={() => null}
        onRetry={onRetry}
        onReact={onReact}
      />
    </ToolCallsShownContext>,
  );
}

describe('BotTurn with tool calls hidden', () => {
  it('trails nothing under a finished turn that only ran tools', () => {
    draw('completed', [ranTools]);
    expect(screen.queryByText(/glm-5/)).toBeNull();
  });

  it('keeps Retry, without the model, on the newest such turn', () => {
    draw('completed', [ranTools], () => {});
    expect(screen.getByRole('button', { name: 'bots.chat.retry' })).toBeTruthy();
    expect(screen.queryByText(/glm-5/)).toBeNull();
  });

  it('keeps Stopped and Retry on a turn stopped before it said anything', () => {
    draw('cancelled', [], () => {});
    expect(screen.getByText(/bots\.chat\.turn\.stopped/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'bots.chat.retry' })).toBeTruthy();
  });

  /**
   * The quiet chat reads like a messenger. What breaks this: a reply that
   * still trails how long it worked, its model and tokens, so the default
   * view reads as a log rather than a conversation.
   */
  it('trails nothing under a reply: no time, model or tokens', () => {
    draw('completed', [replied], () => {});
    expect(document.querySelector('[data-slot="message-trail"]')).toBeNull();
    expect(screen.queryByText(/glm-5/)).toBeNull();
    expect(screen.queryByText(/bots\.chat\.workedFor|bots\.chat\.tokens/)).toBeNull();
  });

  /**
   * What breaks this: a message of the bot's with no bar of its own, a bar
   * that copies or reacts to other words than the ones it floats over, or
   * Retry on every one of them rather than on the last.
   */
  it('puts react and copy on each thing the bot said, and Retry on the last', () => {
    const onRetry = vi.fn();
    const onReact = vi.fn();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    draw('completed', [began, ranTools, replied], onRetry, onReact);

    const bars = [
      ...document.querySelectorAll<HTMLElement>('[data-slot="chat-message-actions"]'),
    ].map((message) => within(message));
    expect(bars).toHaveLength(2);
    const [first, last] = bars as [(typeof bars)[0], (typeof bars)[0]];

    expect(first.getByText('Looking.')).toBeTruthy();
    expect(first.queryByRole('button', { name: 'bots.chat.retry' })).toBeNull();
    fireEvent.click(first.getByRole('button', { name: 'bots.chat.copyReply' }));
    expect(writeText).toHaveBeenCalledWith('Looking.');

    fireEvent.click(last.getByRole('button', { name: 'bots.chat.retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
    fireEvent.click(last.getByRole('button', { name: 'common.chat.emoji.react' }));
    fireEvent.click(
      screen.getAllByRole('button', { name: 'common.chat.emoji.reactWith' })[0] as HTMLElement,
    );
    expect(onReact).toHaveBeenCalledWith('m1', expect.any(String));
  });

  it('trails the time, model and tokens once the tool calls are shown', () => {
    drawShown('completed', [replied]);
    expect(screen.getByText(/glm-5/)).toBeTruthy();
  });

  /**
   * What breaks this: the live line naming the running call ("Searching the
   * web for…") and its clock while the calls are hidden, or staying under
   * the words as they stream in, so a messenger's "typing" reads as a log.
   */
  it('says only that the bot is thinking while a call runs, with no call named', () => {
    draw('running', [running]);
    const line = screen.getByText(/bots\.chat\.turn\.musing\./);
    expect(line.textContent).not.toMatch(/activity/);
  });

  it('draws no live line once the reply streams in', () => {
    const block: ChatTurnBlock = {
      key: 't1',
      turnId: 't1',
      turn: turn('running'),
      asked: [],
      answer: [],
    };
    render(
      <ToolCallsShownContext value={false}>
        <BotTurn
          homeHostLink={<a href="/home-host" />}
          block={block}
          live="Hello"
          current
          subagents={{}}
          images={() => null}
        />
      </ToolCallsShownContext>,
    );
    expect(screen.queryByText(/bots\.chat\.turn\./)).toBeNull();
  });
});

const began = new BotMessageEntity('m0', 't1', 'assistant', 'Looking.', [], at);
const replied = new BotMessageEntity('m1', 't1', 'assistant', 'All set.', [], at);

const running = new BotMessageEntity(
  'a2',
  't1',
  'activity',
  '',
  [
    {
      ...(ranTools.steps[0] as BotToolStep),
      callId: 'c2',
      name: 'web_search',
      input: { query: 'x' },
      output: null,
    },
  ],
  at,
);

function drawShown(status: BotTurnStatus, answer: BotMessageEntity[]) {
  const block: ChatTurnBlock = { key: 't1', turnId: 't1', turn: turn(status), asked: [], answer };
  render(
    <ToolCallsShownContext value>
      <BotTurn
        homeHostLink={<a href="/home-host" />}
        block={block}
        live={undefined}
        current
        subagents={{}}
        images={() => null}
      />
    </ToolCallsShownContext>,
  );
}
