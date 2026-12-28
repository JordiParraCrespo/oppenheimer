import type { BotSkillEntity } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotSkillDialog } from '../dialogs/bot-skill/bot-skill';

/**
 * A skill the bot rewrites while its dialog is open: a regression sent the
 * whole form, so changing its description put the old steps back.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const mutate = vi.hoisted(() => vi.fn());
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useAddBotSkill: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useUpdateBotSkill: () => ({ mutate, isPending: false, error: null }),
}));

const skill = (body: string) =>
  ({
    id: 's-1',
    name: 'release-notes',
    description: 'Writes them',
    body,
    userInvocable: true,
    modelInvocable: true,
  }) as BotSkillEntity;
const save = () => fireEvent.click(screen.getByText('bots.settings.skills.dialog.save'));

afterEach(() => {
  cleanup();
  mutate.mockClear();
});

describe('Edit skill, saved', () => {
  it('sends only what was changed here', async () => {
    const { rerender } = render(
      <BotSkillDialog botId="b-1" skill={skill('Old steps')} onClose={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText('bots.settings.skills.dialog.summary'), {
      target: { value: 'Writes the notes' },
    });
    rerender(<BotSkillDialog botId="b-1" skill={skill('New steps')} onClose={vi.fn()} />);
    expect(
      screen.getByLabelText<HTMLTextAreaElement>('bots.settings.skills.dialog.body').value,
    ).toBe('New steps');
    save();

    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith({
        id: 'b-1',
        skillId: 's-1',
        description: 'Writes the notes',
      }),
    );
  });

  it('closes without a request when nothing was changed', async () => {
    const onClose = vi.fn();
    render(<BotSkillDialog botId="b-1" skill={skill('Steps')} onClose={onClose} />);
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mutate).not.toHaveBeenCalled();
  });
});
