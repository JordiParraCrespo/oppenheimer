import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ApprovedCallLive } from '../bot-transcript/approved-call-live';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) => `${key} ${JSON.stringify(values)}`,
    i18n: { resolvedLanguage: 'en' },
  }),
}));

afterEach(cleanup);

// What breaks this: minutes with nothing on the chat between a yes and the
// turn that reports it, or a line that does not say which call is running.
it('says which approved call is running, and for how long', () => {
  const since = new Date(Date.now() - 26_000);
  render(<ApprovedCallLive call={{ summary: 'Archive 25 threads', since }} />);
  expect(screen.getByRole('status').textContent).toBe(
    'bots.chat.event.running {"summary":"Archive 25 threads"}',
  );
  expect(screen.getByRole('listitem').textContent).toMatch(/2[67]/);
});
