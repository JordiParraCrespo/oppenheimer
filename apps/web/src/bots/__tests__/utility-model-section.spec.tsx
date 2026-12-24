import type { UtilityModelSettingsDto } from '@oppenheimer/shared/schemas/utility-model';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UtilityModelSection } from '../screens/model-providers-settings/utility-model';

/**
 * Settings → Model providers, Titles. What breaks this: Automatic
 * promising a model on a server that has none, a provider the workspace holds
 * no credential for offered as if it worked, Off missing (the one choice that
 * sends nothing anywhere), or a pick saved with the last provider's model.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string>) =>
      values ? `${key} ${Object.values(values).join(' ')}` : key,
  }),
}));

const state = vi.hoisted(() => ({
  data: null as unknown as UtilityModelSettingsDto,
  mutate: null as unknown as ReturnType<typeof vi.fn>,
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSuspenseUtilityModel: () => ({ data: state.data }),
  useUpdateUtilityModel: () => ({
    mutate: state.mutate,
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
}));

vi.mock('@oppenheimer/frontend-web', () => ({
  ErrorAlert: () => null,
}));

vi.mock('@oppenheimer/design-system-web', async (original) => ({
  ...(await original<object>()),
  FieldSelect: ({
    'aria-label': label,
    value,
    options,
    onValueChange,
  }: {
    'aria-label': string;
    value: string | null;
    options: { value: string; label: string }[];
    onValueChange: (value: string) => void;
  }) => (
    <div role="listbox" aria-label={label} data-value={value ?? ''}>
      {options.map((option) => (
        <button type="button" key={option.value} onClick={() => onValueChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  ),
}));

const providerSelect = () =>
  screen.getByRole('listbox', { name: 'settings.modelProviders.utility.providerLabel' });
const labels = (select: HTMLElement) =>
  within(select)
    .getAllByRole('button')
    .map((option) => option.textContent);

afterEach(cleanup);

describe('UtilityModelSection', () => {
  it('says Automatic has no model on a server without one, and offers Off last', () => {
    state.mutate = vi.fn();
    state.data = { provider: null, model: null, available: ['anthropic'], server: false };
    render(<UtilityModelSection />);

    expect(providerSelect().dataset.value).toBe('automatic');
    const options = labels(providerSelect());
    expect(options[0]).toBe('settings.modelProviders.utility.automaticNone');
    expect(options).toContain('Anthropic');
    expect(options).toContain('settings.modelProviders.voice.notConnected OpenAI');
    expect(options.at(-1)).toBe('settings.modelProviders.utility.off');
    expect(
      screen.queryByRole('listbox', { name: 'settings.modelProviders.utility.modelLabel' }),
    ).toBeNull();
  });

  it('shows the chosen provider’s models, its default when none is saved', () => {
    state.mutate = vi.fn();
    state.data = { provider: 'anthropic', model: null, available: ['anthropic'], server: true };
    render(<UtilityModelSection />);

    const model = screen.getByRole('listbox', {
      name: 'settings.modelProviders.utility.modelLabel',
    });
    expect(model.dataset.value).toBe('claude-opus-5-6');
  });

  it('saves a new provider with its model back to the default, and Off as off', () => {
    state.mutate = vi.fn();
    state.data = {
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      available: ['anthropic', 'openai'],
      server: true,
    };
    render(<UtilityModelSection />);

    within(providerSelect()).getByText('OpenAI').click();
    expect(state.mutate).toHaveBeenLastCalledWith({ provider: 'openai', model: null });
    within(providerSelect()).getByText('settings.modelProviders.utility.off').click();
    expect(state.mutate).toHaveBeenLastCalledWith({ provider: 'off', model: null });
    within(providerSelect()).getByText('settings.modelProviders.utility.automatic').click();
    expect(state.mutate).toHaveBeenLastCalledWith({ provider: null, model: null });
  });
});
