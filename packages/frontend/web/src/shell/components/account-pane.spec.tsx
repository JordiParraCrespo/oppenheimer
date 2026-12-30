import { DropdownMenu, DropdownMenuContent } from '@oppenheimer/design-system-web';
import { DEVICE_ACCOUNTS_MAX, type DeviceAccount } from '@oppenheimer/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountPane } from './account-pane';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

const account = (n: number, extra: Partial<DeviceAccount> = {}): DeviceAccount => ({
  userId: `0000000${n}-0000-4000-8000-000000000000`,
  name: `Person ${n}`,
  email: `person${n}@example.com`,
  image: null,
  workspace: { name: `Workspace ${n}`, slug: `workspace-${n}` },
  isDefault: n === 1,
  sessionExpired: false,
  ...extra,
});

function show(accounts: DeviceAccount[], accountId = accounts[0]?.userId ?? null) {
  const handlers = {
    onBack: vi.fn(),
    onPick: vi.fn(),
    onSignInAgain: vi.fn(),
    onAdd: vi.fn(),
    onSignOutAll: vi.fn(),
  };
  render(
    <DropdownMenu open>
      <DropdownMenuContent>
        <AccountPane
          accounts={accounts}
          accountId={accountId}
          signingOutAll={false}
          signOutAllError={null}
          {...handlers}
        />
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  return handlers;
}

describe('the account menu’s list of the device’s accounts', () => {
  it('names each account and its workspace, the tab’s own ticked', () => {
    show([account(1), account(2), account(3)], account(2).userId);

    const rows = screen.getAllByRole('menuitemradio');
    expect(rows.map((row) => row.textContent)).toEqual([
      'P1Person 1Workspace 1',
      'P2Person 2Workspace 2',
      'P3Person 3Workspace 3',
    ]);
    expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
  });

  it('switches to the account picked, from the keyboard as from the pointer', async () => {
    const { onPick } = show([account(1), account(2)]);

    const second = screen.getByRole('menuitemradio', { name: /Person 2/ });
    await act(async () => {
      second.focus();
      fireEvent.keyDown(second, { key: 'Enter' });
    });

    expect(onPick).toHaveBeenCalledWith(account(2));
  });

  it('does nothing when the tab’s own account is picked again', () => {
    const { onPick } = show([account(1), account(2)]);

    fireEvent.click(screen.getByRole('menuitemradio', { name: /Person 1/ }));

    expect(onPick).not.toHaveBeenCalled();
  });

  // Regression: an account whose session ended on the device would be switched
  // to, and every request then refused.
  it('offers an expired account a new sign-in, never a switch', () => {
    const expired = account(2, { sessionExpired: true });
    const { onPick, onSignInAgain } = show([account(1), expired]);

    expect(screen.queryByRole('menuitemradio', { name: /Person 2/ })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: /Person 2.*nav\.signInAgain/ }));

    expect(onSignInAgain).toHaveBeenCalledWith(expired);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('turns Add another account off at the device’s cap, and says how to make room', () => {
    const full = Array.from({ length: DEVICE_ACCOUNTS_MAX }, (_, index) => account(index + 1));
    const { onAdd } = show(full);

    const add = screen.getByRole('menuitem', { name: 'nav.addAccount' });
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('nav.addAccountLimit')).toBeTruthy();
    fireEvent.click(add);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('adds an account and signs out of all below the list', () => {
    const { onAdd, onSignOutAll } = show([account(1), account(2)]);

    fireEvent.click(screen.getByRole('menuitem', { name: 'nav.addAccount' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'nav.signOutAll' }));

    expect(onAdd).toHaveBeenCalledOnce();
    expect(onSignOutAll).toHaveBeenCalledOnce();
    expect(screen.queryByText('nav.addAccountLimit')).toBeNull();
  });
});
