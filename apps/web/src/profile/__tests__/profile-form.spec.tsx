import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ProfileForm,
  type ProfileFormValues,
} from '../screens/profile-settings/profile-details/profile-form';

/**
 * The profile card follows the saved profile, so another device's edit reaches
 * it while it is typed in. Regressions: that read reset the name being typed,
 * and Save sent all three fields, putting the others back.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const onSubmit = vi.fn();
const SAVED: ProfileFormValues = { firstName: 'Ada', lastName: 'Byron', username: 'ada' };
const card = (values = SAVED) => (
  <ProfileForm
    values={values}
    isPending={false}
    saved={false}
    onSubmit={onSubmit}
    onDiscard={vi.fn()}
  />
);
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(`settings.profile.${name}`);
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const save = () => fireEvent.click(screen.getByText('settings.profile.saveChanges'));

afterEach(() => {
  cleanup();
  onSubmit.mockClear();
});

describe('ProfileForm while the profile changes elsewhere', () => {
  it('keeps what was typed, takes the rest, and sends only what was typed', async () => {
    const { rerender } = render(card());
    type('firstName', 'Augusta');
    rerender(card({ ...SAVED, lastName: 'Lovelace' }));

    expect(field('firstName').value).toBe('Augusta');
    expect(field('lastName').value).toBe('Lovelace');
    save();
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ firstName: 'Augusta' }, expect.any(Function)),
    );
  });

  it('is clean on the stored profile after a save, a rewritten username included', async () => {
    const stored = { ...SAVED, username: 'lovelace' };
    onSubmit.mockImplementationOnce((_changes, onSaved) => onSaved(stored));
    const { rerender } = render(card());
    type('username', 'LOVELACE');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    rerender(card(stored));

    await waitFor(() => expect(field('username').value).toBe('lovelace'));
    expect(screen.queryByText('settings.profile.saveChanges')).toBeNull();
  });

  it('discards to the profile as it is now', () => {
    const { rerender } = render(card());
    type('firstName', 'Augusta');
    rerender(card({ ...SAVED, firstName: 'Ada B.' }));
    fireEvent.click(screen.getByText('settings.profile.discard'));

    expect(field('firstName').value).toBe('Ada B.');
    expect(screen.queryByText('settings.profile.saveChanges')).toBeNull();
  });

  it('clears the username with null', async () => {
    render(card());
    type('username', '');
    save();
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ username: null }, expect.any(Function)),
    );
  });
});
