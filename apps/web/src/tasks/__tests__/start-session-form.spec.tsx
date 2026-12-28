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

/**
 * The defaults are live: the first host online changes when a laptop sleeps, a
 * bot edits the task. A regression sent those in place of what the box showed:
 * the task's own text, on another host, with more freedom than was picked.
 */
describe('Start session when its defaults change while it is open', () => {
  const HOSTS = ['mac', 'linux', 'mini'].map((label) => ({ value: label, label }));
  const START = { ...VALUES, hostId: 'mac', repository: null };
  function live() {
    const onSubmit = vi.fn();
    const form = (values: Partial<StartSessionValues>) => (
      <StartSessionForm
        values={{ ...START, ...values }}
        repositories={[]}
        repositoriesStatus={null}
        hosts={HOSTS}
        cloudHosts={[]}
        places={[{ value: 'host', label: 'On a host' }]}
        online={() => true}
        offline={() => null}
        homeOffline={() => null}
        account={() => null}
        branch={() => null}
        folder={(hostId, value, onValueChange) => (
          <button type="button" onClick={() => onValueChange(`/${hostId}/code`)}>
            folder {value ?? 'home'}
          </button>
        )}
        favourites={[]}
        onFavouritesChange={() => {}}
        voice={{ available: false, transcribe: async () => null }}
        pending={false}
        error={null}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />
    );
    const view = render(form({}));
    return {
      change: async (values: Partial<StartSessionValues>) => {
        view.rerender(form(values));
        await settled();
      },
      sent: async () => {
        fireEvent.submit(prompt());
        await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
        return onSubmit.mock.calls[0][0];
      },
    };
  }
  const box = () => (prompt() as HTMLTextAreaElement).value;
  const where = () => screen.getByLabelText('tasks.start.where').textContent;

  it('sends what was typed, on the host it was shown on', async () => {
    const { change, sent } = live();
    fireEvent.change(prompt(), { target: { value: 'My own instructions' } });
    await change({ prompt: 'Renamed by a bot', hostId: 'mini' });
    expect(box()).toBe('My own instructions');
    expect(where()).toContain('mac');
    expect(await sent()).toMatchObject({ prompt: 'My own instructions', hostId: 'mac' });
  });

  it('sends the host, folder and text as picked, over every later change', async () => {
    const { change, sent } = live();
    fireEvent.click(screen.getByLabelText('tasks.start.where'));
    fireEvent.click(await screen.findByText('linux'));
    fireEvent.click(await screen.findByText('folder home'));
    await change({ hostId: 'mini', agent: 'claude-code', model: 'opus' });
    await change({ hostId: 'mac', prompt: 'Renamed by a bot' });
    expect(box()).toBe('Fix the login');
    expect(await sent()).toEqual({ ...START, hostId: 'linux', folder: '/linux/code' });
  });

  it('follows them while nothing was edited, on the screen and in what is sent', async () => {
    const { change, sent } = live();
    await change({ prompt: 'Fix the new login', hostId: 'mini' });
    expect(box()).toBe('Fix the new login');
    expect(where()).toContain('mini');
    expect(await sent()).toMatchObject({ prompt: 'Fix the new login', hostId: 'mini' });
  });
});
