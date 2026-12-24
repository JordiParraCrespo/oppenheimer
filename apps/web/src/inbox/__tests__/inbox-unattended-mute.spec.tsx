import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inboxHeld } from '../lib/inbox-held';
import { InboxSlotsContext } from '../screens/inbox/hooks/use-inbox-slot';
import { InboxUnattendedCard } from '../screens/inbox/inbox-reader/inbox-item-message/inbox-unattended-card/inbox-unattended-card';
import { inboxMuteFailure } from '../screens/inbox/inbox-reader/lib/inbox-mute-failure';

/**
 * An idle session is muted from its card: Mute session mutes that session
 * by its id, and once the mute lands the toast offers an Undo that unmutes
 * it, since the card has left the list. What breaks this: a mute sent for
 * another session, a toast on a refused mute (the card is back, and the toast
 * would say it is gone), a toast after the Undo itself, a refused mute or Undo
 * dropped with the card that asked (nothing would say the session is still
 * muted), or an open reply's hold keeping the muted card on the deck.
 */

const mutate = vi.fn();
let options: {
  onSuccess: (result: { reason: Error | null }, vars: { muted: boolean }) => void;
  onError: (error: Error, vars: { muted: boolean }) => void;
};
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
  inboxHeld.release(item.key);
  inboxMuteFailure.clear();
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

  it('toasts nothing after the Undo lands', () => {
    renderCard();
    options.onSuccess({ reason: null }, { muted: false });
    expect(notifySuccess).not.toHaveBeenCalled();
    expect(inboxMuteFailure.get()).toBeNull();
  });

  it('keeps a refused mute or Undo for the pane, and toasts nothing for it', () => {
    renderCard();
    const refused = new Error('refused');
    options.onSuccess({ reason: refused }, { muted: true });
    expect(notifySuccess).not.toHaveBeenCalled();
    expect(inboxMuteFailure.get()).toEqual({ error: refused, name: 'Review this', muted: true });

    const offline = new Error('offline');
    options.onError(offline, { muted: false });
    expect(inboxMuteFailure.get()).toEqual({ error: offline, name: 'Review this', muted: false });

    // Trying again clears the old failure.
    fireEvent.click(screen.getByRole('button', { name: 'inbox.unattended.mute' }));
    expect(inboxMuteFailure.get()).toBeNull();
  });

  it('lets go of the deck when muted with its reply open', () => {
    inboxHeld.hold(item);
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'inbox.unattended.mute' }));
    expect(inboxHeld.get()).toBeNull();
  });
});
