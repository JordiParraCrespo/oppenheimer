import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotCharacter } from '../screens/bot-profile/bot-profile-settings/bot-profile-card/bot-character';
import { BotGroupSelect } from '../screens/bot-profile/bot-profile-settings/bot-profile-card/bot-group-select';
import type { BotProfileValues } from '../screens/bot-profile/bot-profile-settings/bot-profile-card/bot-profile-form';

/**
 * The Profile card's character and group wait while a save is in flight, as the
 * text fields do. What breaks this: a pick made after Save, which the saved
 * bot then resets the form over, so the reader's change vanishes unsaid.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotGroups: () => ({ data: [] }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/bots">{children}</a>,
}));

afterEach(cleanup);

function Pickers({ pending }: { pending: boolean }) {
  const { control } = useForm<BotProfileValues>({
    defaultValues: {
      name: 'Release Bot',
      description: '',
      avatarColor: 'mint',
      groupId: null,
    },
  });
  return (
    <>
      <BotCharacter
        bot={{ initials: 'RB', name: 'Release Bot' }}
        control={control}
        pending={pending}
      />
      <BotGroupSelect botId="bot-1" control={control} pending={pending} />
    </>
  );
}

const characters = () =>
  screen.getAllByRole('button').filter((button) => button.hasAttribute('aria-pressed'));
const group = () => screen.getByLabelText('bots.settings.profile.group');

describe('Profile pickers', () => {
  it('take a pick while nothing is saving', () => {
    render(<Pickers pending={false} />);
    expect(characters().length).toBe(8);
    expect(characters().every((button) => !(button as HTMLButtonElement).disabled)).toBe(true);
    expect(
      group().hasAttribute('disabled') || group().getAttribute('aria-disabled') === 'true',
    ).toBe(false);
  });

  it('wait while a save is in flight', () => {
    render(<Pickers pending />);
    expect(characters().every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(
      group().hasAttribute('disabled') || group().getAttribute('aria-disabled') === 'true',
    ).toBe(true);
  });
});

/**
 * A picked character is the one the preview shows before Save. What breaks
 * this: the preview drawing the saved one while the draft holds another, so the
 * owner saves a character they never saw.
 */
describe('Profile character preview', () => {
  it('shows the picked character, large, over the name', () => {
    const { container } = render(<Pickers pending={false} />);
    const preview = () =>
      container.querySelector('[data-slot="mascot"]')?.getAttribute('data-mascot');
    expect(preview()).toBe('meitner');
    fireEvent.click(screen.getByRole('button', { name: 'Curie' }));
    expect(preview()).toBe('curie');
    expect(screen.getByRole('button', { name: 'Curie' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('RB')).toBeNull();
  });
});
