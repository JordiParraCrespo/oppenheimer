import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inboxCopy } from '../lib/inbox-copy';
import { InboxGmailCard } from '../sections/inbox-gmail-card';
import { InboxWhatsappCard } from '../sections/inbox-whatsapp-card';

/**
 * A dropped connection's card is the way back: Gmail's Reconnect must name the
 * account that dropped (without it, Google adds another), and a number whose
 * host is off must say to turn it on, or the code the reader is sent to scan
 * never appears.
 */

const start = vi.hoisted(() => ({
  mutate: vi.fn(),
  reset: vi.fn(),
  isPending: false,
  error: null as Error | null,
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children?: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('@oppenheimer/frontend-consumer/react', () => ({ useStartGmailConnection: () => start }));
vi.mock('@oppenheimer/frontend-web', () => ({
  ErrorAlert: ({ fallback }: { fallback: string }) => <p role="alert">{fallback}</p>,
  readableDetail: (text: string) => text,
}));

const t = ((key: string) => key) as never;
const whatsapp = (hostOnline: boolean) =>
  ({
    kind: 'whatsapp',
    account: { label: 'Shop', number: '+34600111222', statusReason: null, hostOnline },
  }) as unknown as Extract<InboxItem, { kind: 'whatsapp' }>;
const gmail = {
  kind: 'gmail',
  connection: { id: 'gm-1', label: 'Work', accountEmail: 'ana@gmail.test' },
} as unknown as Extract<InboxItem, { kind: 'gmail' }>;

afterEach(() => {
  cleanup();
  start.mutate.mockClear();
  start.error = null;
});

describe('the card of a dropped connection', () => {
  it('reconnects the Gmail account that dropped, and says when Google could not be opened', () => {
    const card = <InboxGmailCard item={gmail} copy={inboxCopy(gmail, t)} from="" age="" />;
    const { rerender } = render(card);
    fireEvent.click(screen.getByRole('button', { name: 'settings.mail.reconnect' }));
    expect(start.mutate).toHaveBeenCalledWith('gm-1');

    start.error = new Error('down');
    rerender(<InboxGmailCard item={{ ...gmail }} copy={inboxCopy(gmail, t)} from="" age="" />);
    expect(screen.getByRole('alert').textContent).toBe('settings.mail.startFailed');
  });

  it('sends a dropped number to Settings, and says to turn its host on when it is off', () => {
    expect(inboxCopy(whatsapp(true), t).body).toBe('inbox.whatsapp.body');
    const off = whatsapp(false);
    render(<InboxWhatsappCard item={off} copy={inboxCopy(off, t)} from="" age="" />);
    expect(screen.getByText('inbox.whatsapp.bodyHostOffline')).toBeDefined();
    expect(screen.getByRole('link').getAttribute('href')).toBe('/settings/whatsapp');
  });
});
