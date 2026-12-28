import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotRuntimeForm } from '../screens/bot-home-host/bot-home-host-settings/bot-runtime-form';

/**
 * Where the bot works: moving it into its home is a draft until Save, and
 * it cannot be moved there without a home host (its turns would have
 * nowhere to run) or on a provider Claude Code cannot speak (they would fail).
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

function renderForm(hasHomeHost: boolean, onSubmit = vi.fn(), providerRunsOnHost = true) {
  render(
    <BotRuntimeForm
      values={{ runtime: 'oppenheimer' }}
      hasHomeHost={hasHomeHost}
      providerRunsOnHost={providerRunsOnHost}
      pending={false}
      saved={false}
      onSubmit={onSubmit}
      onDiscard={vi.fn()}
    />,
  );
  return onSubmit;
}

const home = () => screen.getAllByRole('radio')[1] as HTMLElement;
const save = () => screen.queryByRole('button', { name: 'bots.settings.runtime.save' });

describe('BotRuntimeForm', () => {
  it('moves the bot into its home on Save, not on the click', async () => {
    const onSubmit = renderForm(true);
    fireEvent.click(home());

    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(save() as HTMLElement);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ runtime: 'host' }, expect.any(Function)),
    );
  });

  it('cannot move a bot with no home host into a home, and says why', () => {
    renderForm(false);
    expect(home().hasAttribute('disabled') || home().getAttribute('aria-disabled') === 'true').toBe(
      true,
    );
    expect(screen.getByText('bots.settings.runtime.needsHost')).toBeTruthy();
    fireEvent.click(home());
    expect(save()).toBeNull();
  });

  it('cannot move a bot on a provider Claude Code cannot speak into a home, and says why', () => {
    renderForm(true, vi.fn(), false);
    expect(home().hasAttribute('disabled') || home().getAttribute('aria-disabled') === 'true').toBe(
      true,
    );
    expect(screen.getByText('bots.settings.runtime.needsProvider')).toBeTruthy();
    fireEvent.click(home());
    expect(save()).toBeNull();
  });

  it('keeps an unsaved pick over a refetch', () => {
    const card = (runtime: 'oppenheimer' | 'host') => (
      <BotRuntimeForm
        values={{ runtime }}
        hasHomeHost
        providerRunsOnHost
        pending={false}
        saved={false}
        onSubmit={vi.fn()}
        onDiscard={vi.fn()}
      />
    );
    const { rerender } = render(card('host'));
    fireEvent.click(screen.getAllByRole('radio')[0] as HTMLElement);
    // Two reads: the first makes the pick what is saved, the second takes it back.
    rerender(card('oppenheimer'));
    rerender(card('host'));
    expect(screen.getAllByRole('radio')[0]?.getAttribute('aria-checked')).toBe('true');
  });
});
