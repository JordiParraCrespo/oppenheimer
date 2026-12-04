import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InboxSlotsContext } from '../hooks/use-inbox-slot';
import { InboxUnattendedCard } from '../sections/inbox-unattended-card';

/**
 * An idle session is muted from its card: Mute session mutes that session
 * by its id, and once the mute lands the toast offers an Undo that unmutes
 * it, since the card has left the list. What breaks this: a mute sent for
 * another session, a toast on a refused mute (the card is back, and the toast
 * would say it is gone), or a toast after the Undo itself.
 */

const mutate = vi.fn();
let options: { onSuccess: (result: { reason: Error | null }, vars: { muted: boolean }) => void };
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSetSessionsMuted: (given: typeof options) => {
    options = given;
    return { mutate, isPending: false };
  },
}));
const notifySuccess = vi.fn();
vi.mock('@oppenheimer/frontend-web', () => ({
  notifySuccess: (...args: unknown[]) => notifySuccess(...args),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...props }: { children?: ReactNode }) => <a {...props}>{children}</a>,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const item = {
  kind: 'unattended',
  key: 'unattended:s-1:turn:4',
  since: new Date(0),
  projectIds: [],
  low: false,
  session: { id: 's-1', name: 'Review this' },
  unattended: { key: 'unattended:s-1:turn:4', since: new Date(0) },
} as unknown as Extract<InboxItem, { kind: 'unattended' }>;

const copy = { sender: 'Review this', title: 'idle', body: 'Its turn ended.' } as never;

function renderCard() {
  render(
    <InboxSlotsContext value={{ bot: null, session: null }}>
      <InboxUnattendedCard item={item} copy={copy} from="host" age="2h ago" />
    </InboxSlotsContext>,
  );
}

describe('muting an idle session from its card', () => {
  it('mutes that session, and offers an Undo that unmutes it once the mute lands', () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'inbox.unattended.mute' }));
    expect(mutate).toHaveBeenCalledWith({ ids: ['s-1'], muted: true });

    options.onSuccess({ reason: null }, { muted: true });
    expect(notifySuccess).toHaveBeenCalledWith(
      'sessionMuted',
      { name: 'Review this' },
      expect.objectContaining({ label: 'undoMute' }),
    );
    const [, , action] = notifySuccess.mock.calls[0] as [unknown, unknown, { onClick: () => void }];
    action.onClick();
    expect(mutate).toHaveBeenLastCalledWith({ ids: ['s-1'], muted: false });
  });

  it('says nothing when the mute is refused, or after the Undo lands', () => {
    renderCard();
    options.onSuccess({ reason: new Error('refused') }, { muted: true });
    options.onSuccess({ reason: null }, { muted: false });
    expect(notifySuccess).not.toHaveBeenCalled();
  });
});
