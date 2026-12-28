import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StartSessionValues } from '../dialogs/start-session/lib/start-session';
import { StartSessionForm } from '../dialogs/start-session/start-session-form';

/**
 * The Start button, ⌘↩ and the form's own submit start a session under one
 * decision. A regression let the shortcut start one while the button was
 * disabled: on an offline host with nowhere to open, and again while the
 * first launch was still out.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('../dialogs/start-session/start-session-engine', () => ({
  StartSessionEngine: () => null,
}));

afterEach(cleanup);

const VALUES: StartSessionValues = {
  prompt: 'Fix the login',
  repository: 'i-1:101',
  place: 'host',
  hostId: 'h-1',
  agent: 'codex',
  model: null,
  permission: 'auto',
  effort: null,
  branch: null,
  folder: null,
};

function open({ pending = false, ...values }: Partial<StartSessionValues> & { pending?: boolean }) {
  const onSubmit = vi.fn();
  render(
    <StartSessionForm
      values={{ ...VALUES, ...values }}
      repositories={[]}
      repositoriesStatus={null}
      hosts={[{ value: 'h-1', label: 'mac' }]}
      cloudHosts={[]}
      places={[]}
      online={() => false}
      offline={() => null}
      homeOffline={() => 'home offline'}
      account={() => null}
      branch={() => null}
      folder={() => null}
      favourites={[]}
      onFavouritesChange={() => {}}
      voice={{ available: false, transcribe: async () => null }}
      pending={pending}
      error={null}
      onSubmit={onSubmit}
      onCancel={() => {}}
    />,
  );
  return onSubmit;
}

const prompt = () => screen.getByLabelText('tasks.start.prompt');
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

/** Long enough for React Hook Form's validation, which answers in microtasks. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe.each([
  ['Ctrl+Enter', () => fireEvent.keyDown(prompt(), { key: 'Enter', ctrlKey: true })],
  ['Meta+Enter', () => fireEvent.keyDown(prompt(), { key: 'Enter', metaKey: true })],
  ['the form submit', () => fireEvent.submit(prompt())],
])('Start session by %s', (_name, press) => {
  it('waits for an offline host with no repository or folder, as the button does', async () => {
    const onSubmit = open({ repository: null });
    expect(screen.getByText('home offline')).toBeTruthy();
    expect(button('tasks.start.start').disabled).toBe(true);

    press();
    await settled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('does not start a second session while the first launch is out', async () => {
    const onSubmit = open({ pending: true });
    expect(button('tasks.start.queue').disabled).toBe(true);

    press();
    await settled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('queues on an offline host with a repository', async () => {
    const onSubmit = open({});
    expect(button('tasks.start.queue').disabled).toBe(false);

    press();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ hostId: 'h-1', repository: 'i-1:101' });
  });
});
