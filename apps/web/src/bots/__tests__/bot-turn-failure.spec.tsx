import { BotTurnEntity } from '@oppenheimer/frontend-consumer';
import type { BotTurnFailure as FailureKind } from '@oppenheimer/shared/schemas/bot';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotTurnFailure } from '../bot-transcript/bot-turn-failure';

/**
 * A failed turn says whether sending it again can help, from the kind the
 * API recorded. What breaks this: Retry offered where it cannot succeed (a
 * refused key, a spent quota), so the person retries into the same wall; no
 * way to Model providers from a refused key, or to Home host from a host that
 * blocks the bot; a turn from before kinds were
 * recorded drawing nothing; or Show details on an error that already fits,
 * a button that does nothing when pressed; or an error that changes in
 * place without being measured again.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, params, ...rest }: { to: string; params: { botId: string } }) => (
    <a href={to.replace('$botId', params.botId)} {...rest} />
  ),
}));

afterEach(cleanup);

const failed = (failure: FailureKind | null) =>
  new BotTurnEntity(
    't1',
    'failed',
    'anthropic',
    'm',
    'upstream said no',
    0,
    0,
    false,
    new Date(),
    new Date(),
    new Date(),
    null,
    null,
    failure,
  );

function draw(failure: FailureKind | null) {
  const onRetry = vi.fn();
  const onOpenProviders = vi.fn();
  render(
    <BotTurnFailure
      botId="b1"
      turn={failed(failure)}
      onRetry={onRetry}
      retrying={false}
      onOpenProviders={onOpenProviders}
    />,
  );
  return { onRetry, onOpenProviders };
}

describe('BotTurnFailure', () => {
  it('offers Retry for a failure that passes, and says it usually does', () => {
    const { onRetry } = draw('rate_limit');
    expect(screen.getByText('bots.chat.failure.rate_limit')).toBeTruthy();
    const retry = screen.getByRole('button', { name: 'bots.chat.retry' });
    expect(retry.getAttribute('type')).toBe('button');
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'bots.chat.openProviders' })).toBeNull();
  });

  it('points a refused key at Model providers instead of Retry', () => {
    const { onOpenProviders } = draw('credential');
    expect(screen.queryByRole('button', { name: 'bots.chat.retry' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.openProviders' }));
    expect(onOpenProviders).toHaveBeenCalledOnce();
  });

  it('points a host that blocks the bot at its Home host instead of Retry', () => {
    draw('host_blocked');
    expect(screen.getByText('bots.chat.failure.host_blocked')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'bots.chat.retry' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'bots.chat.openProviders' })).toBeNull();
    const link = screen.getByRole('link', { name: 'bots.chat.openHomeHost' });
    expect(link.getAttribute('href')).toBe('/bots/b1/settings/home-host');
    // A button's own attribute, which a link would carry as a wrong media type.
    expect(link.getAttribute('type')).toBeNull();
  });

  it.each(['usage_limit', 'refused', 'time_limit'] as const)(
    'offers no Retry for %s, which the same message meets again',
    (kind) => {
      draw(kind);
      expect(screen.getByText(`bots.chat.failure.${kind}`)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'bots.chat.retry' })).toBeNull();
    },
  );

  it('reads a turn that failed before kinds were recorded as the general failure, with Retry', () => {
    draw(null);
    expect(screen.getByText('bots.chat.failed')).toBeTruthy();
    expect(screen.getByText('upstream said no')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'bots.chat.retry' })).toBeTruthy();
  });

  it('offers Show details only once the error runs past its three lines', () => {
    const turn = (error: string) =>
      new BotTurnEntity(
        't1',
        'failed',
        'anthropic',
        'm',
        error,
        0,
        0,
        false,
        new Date(),
        new Date(),
        new Date(),
        null,
        null,
        'interrupted',
      );
    const { container, rerender } = render(
      <BotTurnFailure botId="b1" turn={turn('The turn was interrupted.')} retrying={false} />,
    );
    expect(screen.queryByRole('button', { name: 'bots.chat.errorDetails' })).toBeNull();

    const box = container.querySelector('[data-slot="chat-error-banner"] p') as HTMLElement;
    Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 200 });
    Object.defineProperty(box, 'clientHeight', { configurable: true, value: 60 });
    rerender(
      <BotTurnFailure
        botId="b1"
        turn={turn('A longer error\nover\nmany\nlines')}
        retrying={false}
      />,
    );

    const details = screen.getByRole('button', { name: 'bots.chat.errorDetails' });
    fireEvent.click(details);
    expect(details.getAttribute('aria-expanded')).toBe('true');
    expect(details.textContent).toBe('bots.chat.errorLess');
  });
});
