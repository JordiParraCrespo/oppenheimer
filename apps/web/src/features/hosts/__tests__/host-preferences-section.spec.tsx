import type { HostPreferencesDto } from '@oppenheimer/shared/schemas/host';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostPreferences } from '../sections/host-preferences';

/**
 * A host's Settings. What breaks this: a setting the host's environment pins
 * offered as if the console could change it, a value set on the host (`90m`)
 * missing from its select, or a pick that sends every row and overwrites the
 * others with what the console last read.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${Object.values(values).join(' ')}` : key,
  }),
}));

const state = vi.hoisted(() => ({
  data: null as unknown as HostPreferencesDto,
  mutate: null as unknown as ReturnType<typeof vi.fn>,
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSuspenseHostPreferences: () => ({ data: state.data }),
  useUpdateHostPreferences: () => ({
    mutate: state.mutate,
    isPending: false,
    error: null,
    reset: vi.fn(),
  }),
}));

vi.mock('@oppenheimer/frontend-web', () => ({ ErrorAlert: () => null }));

vi.mock('@oppenheimer/design-system-web', async (original) => ({
  ...(await original<object>()),
  FieldSelect: ({
    'aria-label': label,
    value,
    options,
    disabled,
    onValueChange,
  }: {
    'aria-label': string;
    value: string;
    options: { value: string; label: string }[];
    disabled?: boolean;
    onValueChange: (value: string) => void;
  }) => (
    <div role="listbox" aria-label={label} aria-disabled={disabled} data-value={value}>
      {options.map((option) => (
        <button
          type="button"
          key={option.value}
          disabled={disabled}
          onClick={() => onValueChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  ),
}));

const base: HostPreferencesDto = {
  idleStop: 'default',
  agentUpdates: 'default',
  whatsapp: 'default',
  telegram: 'default',
  deviceScreenWidth: 'default',
  releaseChannel: 'stable',
  pinned: [],
  restarting: false,
};

afterEach(cleanup);

describe('HostPreferences', () => {
  it('shows a pinned setting with the variable that sets it, its select off', () => {
    state.mutate = vi.fn();
    state.data = { ...base, telegram: 'off', pinned: ['telegram'] };
    render(<HostPreferences hostId="host-1" />);

    const row = screen.getByTestId('host-preference-telegram');
    expect(within(row).getByText('hosts.preferences.pinned RUNNER_TELEGRAM')).toBeTruthy();
    expect(
      within(row).getByRole('listbox', { name: 'hosts.preferences.telegram.label' }).ariaDisabled,
    ).toBe('true');
  });

  it('lists a value set on the host that is not one of its choices', () => {
    state.mutate = vi.fn();
    state.data = { ...base, idleStop: '90m' };
    render(<HostPreferences hostId="host-1" />);

    const select = screen.getByRole('listbox', { name: 'hosts.preferences.idleStop.label' });
    expect(select.dataset.value).toBe('90m');
    expect(within(select).getByText('hosts.preferences.values.minutes 90')).toBeTruthy();
  });

  it('shows a duration the host spells another way as it is written', () => {
    state.mutate = vi.fn();
    state.data = { ...base, idleStop: '1h30m', pinned: ['idleStop'] };
    render(<HostPreferences hostId="host-1" />);

    const select = screen.getByRole('listbox', { name: 'hosts.preferences.idleStop.label' });
    expect(within(select).getByText('1h30m')).toBeTruthy();
  });

  it('saves only the row that was picked', () => {
    state.mutate = vi.fn();
    state.data = { ...base };
    render(<HostPreferences hostId="host-1" />);

    within(screen.getByRole('listbox', { name: 'hosts.preferences.releaseChannel.label' }))
      .getByText('hosts.preferences.values.beta')
      .click();
    expect(state.mutate).toHaveBeenCalledWith({
      id: 'host-1',
      change: { releaseChannel: 'beta' },
    });
  });
});
