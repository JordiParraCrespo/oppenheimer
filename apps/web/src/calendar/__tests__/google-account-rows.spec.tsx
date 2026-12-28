import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { GoogleAccountRows } from '../calendar-sidebar/google-account-rows';

/**
 * Remove account asks first, and a refusal is said in that confirmation. The
 * mutation was once the list's, so the next account's confirmation opened
 * with the last one's error in it.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { email?: string }) =>
      options?.email ? `${key}:${options.email}` : key,
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<object>()),
  useErrorMessage: () => (error: unknown, fallback: string) =>
    error ? { message: fallback } : null,
}));

const account = (id: string) => ({ id, accountEmail: `${id}@example.com`, colorIndex: 0 });
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSuspenseGoogleCalendarConnections: () => ({
    data: [account('ada'), account('bob')],
    error: null,
  }),
  useLatestGoogleCalendarRead: () => ({ read: undefined, updatedAt: 0 }),
  useStartGoogleCalendarConnection: () => ({
    mutate: vi.fn(),
    reset: vi.fn(),
    error: null,
    isPending: false,
  }),
  // Refused, as React Query holds it: with the component that called it.
  useRemoveGoogleCalendarConnection: () => {
    const [error, setError] = useState<Error | null>(null);
    return { mutate: () => setError(new Error('no')), error, isPending: false };
  },
}));
vi.mock('../calendar-sidebar/google-account-status', () => ({ GoogleAccountStatus: () => null }));

afterEach(cleanup);

it("a refused removal is said in its own confirmation, never in the next account's", async () => {
  render(<GoogleAccountRows />);
  const ask = (email: string) =>
    fireEvent.click(
      screen.getByRole('button', { name: `calendar.google.removeLabel:${email}`, hidden: true }),
    );

  ask('ada@example.com');
  fireEvent.click(screen.getByRole('button', { name: 'calendar.google.remove' }));
  expect(screen.getByText('calendar.google.removeFailed')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));

  ask('bob@example.com');
  expect(screen.getByText('calendar.google.removeTitle:bob@example.com')).toBeTruthy();
  expect(screen.queryByText('calendar.google.removeFailed')).toBeNull();
});
