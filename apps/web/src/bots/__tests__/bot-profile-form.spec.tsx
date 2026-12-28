import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useController } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BotProfileControl,
  BotProfileForm,
  type BotProfileValues,
} from '../screens/bot-profile/bot-profile-settings/bot-profile-card/bot-profile-form';

/**
 * The Profile card as one draft: the save row appears only once something
 * changed, the colour, the face and the group included (they used to save on the
 * click, the only fields of the bot's settings that did), a blank name is
 * refused on the field rather than sent, what is sent is trimmed the way the
 * API's schema would trim it, and only what changed is sent, so an untouched
 * group never moves the bot to the end of it.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

/** Stands in for the colour row: binds the field the way `BotAvatarColor` does. */
function CoralButton({ control }: { control: BotProfileControl }) {
  const { field } = useController({ control, name: 'avatarColor' });
  return (
    <button
      type="button"
      aria-pressed={field.value === 'coral'}
      onClick={() => field.onChange('coral')}
    >
      Coral
    </button>
  );
}

/** Stands in for the face row: binds the field the way `BotAvatarFace` does. */
function TophatButton({ control }: { control: BotProfileControl }) {
  const { field } = useController({ control, name: 'avatarFace' });
  return (
    <button
      type="button"
      onClick={() => field.onChange({ hat: 'tophat', eyes: 'dots', mouth: 'smile' })}
    >
      Top hat
    </button>
  );
}

function renderForm(onSubmit = vi.fn(), saved = false) {
  render(
    <BotProfileForm
      values={{
        name: 'New Bot',
        description: '',
        avatarColor: 'mint',
        avatarFace: null,
        groupId: null,
      }}
      pending={false}
      saved={saved}
      onSubmit={onSubmit}
      onDiscard={vi.fn()}
    >
      {(control) => (
        <>
          <CoralButton control={control} />
          <TophatButton control={control} />
        </>
      )}
    </BotProfileForm>,
  );
  return onSubmit;
}

const save = () => screen.queryByRole('button', { name: 'bots.settings.profile.save' });

describe('BotProfileForm', () => {
  it('offers Save only once the name or description changed', () => {
    renderForm();
    expect(save()).toBeNull();

    fireEvent.change(screen.getByLabelText('bots.settings.profile.name'), {
      target: { value: 'Release Bot' },
    });

    expect(save()).not.toBeNull();
  });

  it('sends the name and description trimmed', async () => {
    const onSubmit = renderForm();
    fireEvent.change(screen.getByLabelText('bots.settings.profile.name'), {
      target: { value: '  Release Bot ' },
    });
    fireEvent.change(screen.getByLabelText('bots.settings.profile.description'), {
      target: { value: ' Ships changes ' },
    });
    fireEvent.click(save() as HTMLElement);

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        { name: 'Release Bot', description: 'Ships changes' },
        expect.any(Function),
      ),
    );
  });

  it('sends only the fields that changed', async () => {
    const onSubmit = renderForm();
    fireEvent.change(screen.getByLabelText('bots.settings.profile.name'), {
      target: { value: 'Release Bot' },
    });
    fireEvent.click(save() as HTMLElement);

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ name: 'Release Bot' }, expect.any(Function)),
    );
  });

  it('keeps a colour pick as a draft until Save, then sends it alone', async () => {
    const onSubmit = renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Coral' }));

    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(save() as HTMLElement);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ avatarColor: 'coral' }, expect.any(Function)),
    );
  });

  it('keeps a face pick as a draft until Save, then sends it alone', async () => {
    const onSubmit = renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Top hat' }));

    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(save() as HTMLElement);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        { avatarFace: { hat: 'tophat', eyes: 'dots', mouth: 'smile' } },
        expect.any(Function),
      ),
    );
  });

  it('puts the colour back on Discard', () => {
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Coral' }));
    fireEvent.click(screen.getByRole('button', { name: 'bots.settings.profile.discard' }));

    expect(screen.getByRole('button', { name: 'Coral' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(save()).toBeNull();
  });

  it('refuses a blank name on the field and sends nothing', async () => {
    const onSubmit = renderForm();
    const name = screen.getByLabelText('bots.settings.profile.name');
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.click(save() as HTMLElement);

    await waitFor(() => expect(name.getAttribute('aria-invalid')).toBe('true'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('puts the name back on Discard', () => {
    renderForm();
    const name = screen.getByLabelText('bots.settings.profile.name') as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Something else' } });
    fireEvent.click(screen.getByRole('button', { name: 'bots.settings.profile.discard' }));

    expect(name.value).toBe('New Bot');
    expect(save()).toBeNull();
  });

  it('keeps what was typed and picked over a refetch, takes the rest, and sends only the edits', async () => {
    const onSubmit = vi.fn();
    const saved = {
      name: 'New Bot',
      description: '',
      avatarColor: 'mint' as const,
      avatarFace: null,
      groupId: null,
    };
    const card = (values: BotProfileValues) => (
      <BotProfileForm
        values={values}
        pending={false}
        saved={false}
        onSubmit={onSubmit}
        onDiscard={vi.fn()}
      >
        {(control) => <TophatButton control={control} />}
      </BotProfileForm>
    );
    const field = (name: string) =>
      screen.getByLabelText<HTMLInputElement>(`bots.settings.profile.${name}`);
    const { rerender } = render(card(saved));
    fireEvent.change(field('name'), { target: { value: 'Release Bot ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Top hat' }));
    rerender(
      card({
        ...saved,
        description: 'Ships changes',
        avatarFace: { hat: 'cap', eyes: 'dots', mouth: 'smile' },
      }),
    );
    expect(field('name').value).toBe('Release Bot ');
    expect(field('description').value).toBe('Ships changes');

    const face = { hat: 'tophat', eyes: 'dots', mouth: 'smile' } as const;
    onSubmit.mockImplementationOnce((_changes, onSaved) =>
      onSaved({ ...saved, name: 'Release Bot', avatarFace: face }),
    );
    fireEvent.click(save() as HTMLElement);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        { name: 'Release Bot', avatarFace: face },
        expect.any(Function),
      ),
    );
    await waitFor(() => expect(save()).toBeNull());
    expect(field('name').value).toBe('Release Bot');
  });
});
