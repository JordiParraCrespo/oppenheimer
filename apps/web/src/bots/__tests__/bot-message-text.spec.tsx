import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotMessageText } from '../bot-transcript/bot-message-text/bot-message-text';

/**
 * A long message you sent, folded in the chat. What breaks this: a pasted
 * log of a thousand lines drawn whole in its card, a fold that cannot be
 * opened, or a short message given a Show all it does not need.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values?.lines ? `${key}:${values.lines}` : key,
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

const log = Array.from({ length: 1000 }, (_, line) => `line ${line + 1}`).join('\n');

describe('BotMessageText', () => {
  it('shows a long message folded to its first lines, and opens it whole', () => {
    const { container } = render(<BotMessageText text={log} />);

    expect(container.textContent).toContain('line 12');
    expect(container.textContent).not.toContain('line 13');
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.fold.showAll:1000' }));
    expect(container.textContent).toContain('line 1000');
    expect(screen.getByRole('button', { name: 'bots.chat.fold.showLess' })).toBeTruthy();
  });

  it('shows a short message whole, with nothing to open', () => {
    const { container } = render(<BotMessageText text={'two\nlines'} />);

    expect(container.textContent).toBe('two\nlines');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('marks the /command a message starts with, and nothing in a message without one', () => {
    const { container, rerender } = render(<BotMessageText text="/ship fix the build" />);

    expect(container.querySelector('[data-slot="chat-command"]')?.textContent).toBe('/ship');
    expect(container.textContent).toBe('/ship fix the build');
    rerender(<BotMessageText text="run /ship later" />);
    expect(container.querySelector('[data-slot="chat-command"]')).toBeNull();
  });

  it('shows what the /command does on focus, and no tooltip for a command it cannot describe', async () => {
    const { container, rerender } = render(
      <BotMessageText
        text="/ship it"
        describeCommand={(command) => (command === '/ship' ? 'Cut a release' : undefined)}
      />,
    );

    const mark = container.querySelector('[data-slot="chat-command"]')
      ?.parentElement as HTMLElement;
    fireEvent.focus(mark);
    expect(await screen.findByText('Cut a release')).toBeTruthy();
    rerender(<BotMessageText text="/other it" describeCommand={() => undefined} />);
    expect(container.querySelector('[tabindex]')).toBeNull();
  });
});
