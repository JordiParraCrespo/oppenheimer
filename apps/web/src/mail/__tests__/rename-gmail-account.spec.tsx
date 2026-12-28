import type { GmailConnectionEntity } from '@oppenheimer/frontend-consumer';
import { useGmailConnections } from '@oppenheimer/frontend-consumer/react';
import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GmailAccountRow } from '../screens/mail-settings/gmail-accounts/gmail-account-row';

/**
 * A rename settles the dialog that started it and no other. What breaks this:
 * a dialog that can be dismissed under its own write, whose late answer then
 * closes the one opened since and drops the name being typed there.
 *
 * The row, the dialog and the write are the real ones over a fake repository.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

const WORK = {
  id: 'gmail-1',
  label: 'Work',
  accountEmail: 'sam@example.com',
  needsReconnect: false,
} as GmailConnectionEntity;

/** The row as the settings list draws it: from the cache the rename writes to. */
function Row() {
  const { data } = useGmailConnections({ enabled: true });
  return data?.[0] ? <GmailAccountRow connection={data[0]} /> : null;
}

async function openRow() {
  const answers: { resolve: (row: GmailConnectionEntity) => void; reject: (e: Error) => void }[] =
    [];
  const rename = vi.fn(
    (_id: string, _label: string) =>
      new Promise<GmailConnectionEntity>((resolve, reject) => answers.push({ resolve, reject })),
  );
  const app = {
    container: {
      get: (token: symbol) =>
        token.description === 'MailRepository'
          ? { rename, findConnections: async () => [WORK] }
          : undefined,
    },
  } as unknown as OppenheimerApp;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OppenheimerProvider app={app}>
        <Row />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  await screen.findByText('settings.mail.rename');
  return { rename, answers };
}

const openRename = () => fireEvent.click(screen.getByText('settings.mail.rename'));
const label = () => screen.queryByLabelText<HTMLInputElement>('settings.mail.labelField');
const type = (value: string) =>
  fireEvent.change(label() as HTMLInputElement, { target: { value } });
const pressSave = () => fireEvent.click(screen.getByRole('button', { name: 'settings.mail.save' }));
const pressEscape = () => fireEvent.keyDown(label() as HTMLInputElement, { key: 'Escape' });
/** Long enough for the mutation's answer, or a dismissal, to reach the screen. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe('renaming a Gmail account', () => {
  it('keeps the dialog while its rename is pending, then closes it', async () => {
    const { rename, answers } = await openRow();
    openRename();
    type('Personal');
    pressSave();
    await waitFor(() => expect(rename).toHaveBeenCalledTimes(1));
    await settle();

    pressEscape();
    await settle();
    expect(label()?.value).toBe('Personal');
    expect(screen.queryByRole('button', { name: 'common.close' })).toBeNull();

    answers[0]?.resolve({ ...WORK, label: 'Personal' } as GmailConnectionEntity);
    await waitFor(() => expect(label()).toBeNull());
  });

  it('leaves a dialog opened since alone when an earlier rename answers', async () => {
    const { rename, answers } = await openRow();
    openRename();
    type('Personal');
    pressSave();
    // Dismissed before the write reads as pending, so nothing holds it yet.
    pressEscape();
    await waitFor(() => expect(rename).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(label()).toBeNull());

    openRename();
    type('Second draft');
    answers[0]?.resolve({ ...WORK, label: 'Personal' } as GmailConnectionEntity);
    await settle();

    expect(label()?.value).toBe('Second draft');
    pressSave();
    await waitFor(() => expect(rename).toHaveBeenCalledTimes(2));
    expect(rename).toHaveBeenLastCalledWith('gmail-1', 'Second draft');
  });

  it('keeps the typed name and can be dismissed once the rename fails', async () => {
    const { answers } = await openRow();
    openRename();
    type('Personal');
    pressSave();
    await waitFor(() => expect(answers).toHaveLength(1));
    answers[0]?.reject(new Error('offline'));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(label()?.value).toBe('Personal');
    pressEscape();
    await waitFor(() => expect(label()).toBeNull());
  });
});
