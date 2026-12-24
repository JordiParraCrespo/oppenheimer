import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileDetailsRows } from '../screens/profile-settings/profile-details/profile-details-rows';

/**
 * What is typed on the profile card outlives a refresh of the profile (a
 * window focus, a picture saved from the same card): only a save that went
 * through or Discard ends a draft. What breaks this: the form resetting every
 * field when one saved value moves, or a kept field staying an edit after the
 * save that settled it, which would hold it back from every later refresh.
 *
 * The card, its query and its write are the real ones over a fake service.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

const SAM = {
  id: 'user-1',
  email: 'sam@example.com',
  firstName: 'Sam',
  lastName: 'West',
  username: 'sam',
  avatarUrl: null,
  initials: 'SW',
};
type Saved = typeof SAM;

async function openCard() {
  let saved = SAM;
  const update = vi.fn<(dto: unknown) => Promise<Saved>>();
  const service = { get: vi.fn(async () => saved), update };
  const app = {
    container: {
      get: (token: symbol) => (token.description === 'ProfileService' ? service : undefined),
    },
  } as unknown as OppenheimerApp;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OppenheimerProvider app={app}>
        <Suspense>
          <ProfileDetailsRows />
        </Suspense>
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  await screen.findByLabelText('settings.profile.firstName');

  return {
    update,
    /** A read that left before the save: it answers later, with the profile as it was. */
    slowRead: () => {
      const before = saved;
      let answer = () => {};
      service.get.mockImplementationOnce(
        () => new Promise<Saved>((resolve) => (answer = () => resolve(before))),
      );
      void client.refetchQueries();
      return async () => {
        await act(async () => {
          answer();
          await new Promise((resolve) => setTimeout(resolve, 20));
        });
      };
    },
    /** The server's profile moved, and the console reads it again. */
    refresh: async (change: Partial<Saved>) => {
      saved = { ...saved, ...change };
      await act(async () => {
        await client.refetchQueries();
        // React Query tells the screen on a timer of its own.
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    },
    /** The next save answers with the profile as the server stored it. */
    answerSave: (change: Partial<Saved>) =>
      update.mockImplementationOnce(async () => {
        saved = { ...saved, ...change };
        return saved;
      }),
  };
}

const field = (name: 'firstName' | 'lastName' | 'username') =>
  screen.getByLabelText<HTMLInputElement>(`settings.profile.${name}`);
const type = (name: Parameters<typeof field>[0], value: string) =>
  fireEvent.change(field(name), { target: { value } });
const save = () => screen.queryByRole('button', { name: 'settings.profile.saveChanges' });
const pressSave = () => fireEvent.click(save() as HTMLElement);

describe('the profile card while the profile is read again', () => {
  it('keeps the edited field, follows the clean one, and saves both', async () => {
    const card = await openCard();
    type('firstName', 'Draft');
    const offered = save();

    await card.refresh({ lastName: 'East' });

    await waitFor(() => expect(field('lastName').value).toBe('East'));
    expect(field('firstName').value).toBe('Draft');
    // The same button, not a new one: a remount would drop its focus.
    expect(save()).toBe(offered);

    card.answerSave({ firstName: 'Draft' });
    pressSave();
    await waitFor(() =>
      expect(card.update).toHaveBeenCalledWith({
        firstName: 'Draft',
        lastName: 'East',
        username: 'sam',
      }),
    );
  });

  it('discards to the latest saved values', async () => {
    const card = await openCard();
    type('firstName', 'Draft');
    await card.refresh({ firstName: 'Samuel', lastName: 'East' });

    fireEvent.click(screen.getByRole('button', { name: 'settings.profile.discard' }));

    expect(field('firstName').value).toBe('Samuel');
    expect(field('lastName').value).toBe('East');
    expect(save()).toBeNull();

    await card.refresh({ firstName: 'Sammy' });
    await waitFor(() => expect(field('firstName').value).toBe('Sammy'));
  });

  it('reads a field typed back to the new saved value as clean', async () => {
    const card = await openCard();
    type('firstName', 'Draft');
    await card.refresh({ firstName: 'Samuel' });
    expect(field('firstName').value).toBe('Draft');

    type('firstName', 'Samuel');

    expect(save()).toBeNull();
    await card.refresh({ firstName: 'Sammy' });
    await waitFor(() => expect(field('firstName').value).toBe('Sammy'));
    expect(save()).toBeNull();
  });

  it('settles a draft the refresh caught up with, and keeps the others', async () => {
    const card = await openCard();
    type('firstName', 'Draft');
    type('lastName', 'East');

    await card.refresh({ lastName: 'East' });
    expect(save()).not.toBeNull();
    await card.refresh({ lastName: 'North' });

    await waitFor(() => expect(field('lastName').value).toBe('North'));
    expect(field('firstName').value).toBe('Draft');

    await card.refresh({ firstName: 'Draft' });
    await waitFor(() => expect(save()).toBeNull());
  });
});

describe('the profile card after a save', () => {
  it('adopts what the server stored, reads Saved, and follows the next refresh', async () => {
    const card = await openCard();
    type('firstName', ' Draft ');
    type('username', ' SamWest ');
    card.answerSave({ firstName: 'Draft', username: 'samwest' });
    pressSave();

    expect(await screen.findByText('settings.profile.saved')).toBeTruthy();
    expect(field('firstName').value).toBe('Draft');
    expect(field('username').value).toBe('samwest');
    expect(save()).toBeNull();

    await card.refresh({ firstName: 'Sammy', username: 'sammy' });
    await waitFor(() => expect(field('firstName').value).toBe('Sammy'));
    expect(field('username').value).toBe('sammy');
    expect(save()).toBeNull();
  });

  it('keeps the saved name when a read from before the save answers after it', async () => {
    const card = await openCard();
    type('firstName', 'Draft');
    const answerRead = card.slowRead();
    card.answerSave({ firstName: 'Draft' });
    pressSave();
    await screen.findByText('settings.profile.saved');

    await answerRead();

    expect(field('firstName').value).toBe('Draft');
  });

  it('adopts an answer that changes nothing saved', async () => {
    const card = await openCard();
    type('username', 'SAM');
    card.answerSave({});
    pressSave();

    expect(await screen.findByText('settings.profile.saved')).toBeTruthy();
    expect(field('username').value).toBe('sam');
    expect(save()).toBeNull();
  });

  it('keeps the draft and the failure when the save fails, through a refresh', async () => {
    const card = await openCard();
    type('firstName', 'Draft');
    card.update.mockRejectedValueOnce(new Error('offline'));
    pressSave();
    const alert = await screen.findByRole('alert');

    await card.refresh({ lastName: 'East' });

    await waitFor(() => expect(field('lastName').value).toBe('East'));
    expect(field('firstName').value).toBe('Draft');
    expect(alert.isConnected).toBe(true);

    card.answerSave({ firstName: 'Draft' });
    pressSave();
    expect(await screen.findByText('settings.profile.saved')).toBeTruthy();
  });

  it('keeps a refused field marked through a refresh of another', async () => {
    const card = await openCard();
    type('username', 'not a handle');
    pressSave();
    await waitFor(() => expect(field('username').getAttribute('aria-invalid')).toBe('true'));

    await card.refresh({ lastName: 'East' });

    await waitFor(() => expect(field('lastName').value).toBe('East'));
    expect(field('username').getAttribute('aria-invalid')).toBe('true');
    type('username', 'handle');
    await waitFor(() => expect(field('username').getAttribute('aria-invalid')).toBe('false'));
  });
});
