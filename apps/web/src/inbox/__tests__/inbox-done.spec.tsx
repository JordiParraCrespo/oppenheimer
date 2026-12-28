import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { type ReactNode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '@/__tests__/support/kernel';
import { useInboxMarks } from '../hooks/use-inbox-marks';
import { InboxCurrent } from '../screens/inbox/inbox-reader/inbox-current';
import {
  approvalItem,
  botNoticeItem,
  gmailItem,
  noticeItem,
  pullItem,
  reportItem,
  runItem,
  sessionItem,
  taskItem,
  unattendedItem,
  whatsappItem,
} from './inbox-items.spec-support';

/**
 * Every card on the deck has Done, and Done only marks that occurrence of
 * the Inbox. What breaks this: a card the deck draws with no Done (a session
 * whose agent waits, a bot's approval: the 2026-11-28 report), Done or E
 * answering, approving, denying or stopping what the card is about, or a
 * pending card put away with nothing saying the agent still waits.
 *
 * The deck is drawn for real, with its marks written through the product
 * package into a kernel that records every call any repository gets: the one
 * call Done may make is the Inbox's own `putMark` (a task an agent made is
 * the one exception: Done also takes it up, so it stays on the board as it
 * is and does not wait again). What the list holds and the
 * card's body are given, as the list and the cards have their own specs.
 */

const listing = vi.hoisted(() => ({ item: null as InboxItem | null, advance: vi.fn() }));
const info = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@oppenheimer/frontend-web', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-web')>()),
  notifyNotice: info,
}));

vi.mock('@oppenheimer/frontend-consumer/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-consumer/react')>()),
  useSessions: () => ({ data: 0 }),
}));

vi.mock('@tanstack/react-router', () => ({ Link: () => null }));

vi.mock('../hooks/use-inbox-listing', () => ({
  useInboxListing: () => {
    const item = listing.item;
    const open = item ? [item] : [];
    return {
      inbox: { open, projects: [], answered: new Set(), error: null },
      search: { item: item?.key ?? null, advance: listing.advance },
      open,
      done: [],
      current: item,
      visit: { later: [], done: [], doneItems: {}, cleared: [], following: {} },
    };
  },
}));

vi.mock('../lib/inbox-copy', () => ({
  inboxCopy: () => ({ source: 'source', subject: 'subject', body: 'body' }),
  inboxFrom: () => 'from',
}));

vi.mock('../screens/inbox/inbox-reader/inbox-item-message/inbox-item-message', () => ({
  InboxItemMessage: () => <p>card</p>,
}));

/** Every call any repository gets, as `Token.method`, with its arguments. */
let calls: { call: string; args: unknown[] }[] = [];
/** Whether the server refuses the mark. */
let refuse = false;
/** Marks the server holds unanswered, to be answered in the order a spec picks. */
let held: (() => void)[] | null = null;

const kernel = kernelResolving(
  (token) =>
    new Proxy(
      {},
      {
        get:
          (_, method) =>
          (...args: unknown[]) => {
            calls.push({ call: `${token}.${String(method)}`, args });
            if (refuse) return Promise.reject(new Error('refused'));
            const saved = { itemKey: args[0], mark: args[1], until: null };
            if (held) {
              const queue = held;
              return new Promise((resolve) => queue.push(() => resolve(saved)));
            }
            return Promise.resolve(saved);
          },
      },
    ),
);

function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <OppenheimerProvider app={kernel}>{children}</OppenheimerProvider>
    </QueryClientProvider>
  );
}

function deck(item: InboxItem) {
  listing.item = item;
  return render(<InboxCurrent />, { wrapper: Providers });
}

const waitingSession = sessionItem();
const approval = approvalItem();

const EVERY_KIND: InboxItem[] = [
  waitingSession,
  sessionItem({
    key: 'session:s-2:s3',
    session: sessionEntity({ id: 's-2', state: 'waiting-on-you', lifecycle: 'failed' }),
  }),
  approval,
  noticeItem(),
  unattendedItem(),
  botNoticeItem(),
  pullItem(),
  runItem(),
  reportItem(),
  taskItem(),
  whatsappItem(),
  gmailItem(),
];

const done = () => screen.getByRole('button', { name: 'inbox.dock.done' });

beforeEach(() => {
  calls = [];
  refuse = false;
  held = null;
  info.mockClear();
  // Reduced motion: Done marks at once, with no card animation to wait out.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce') || query.includes('min-width'),
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Done on the Inbox deck', () => {
  it.each(EVERY_KIND.map((item) => [item.key, item] as const))(
    'is on the dock for %s',
    (_, item) => {
      deck(item);
      expect(done().hasAttribute('disabled')).toBe(false);
    },
  );

  it('says the agent keeps waiting on a card whose answer is still owed, and only there', () => {
    deck(waitingSession);
    expect(screen.getByText('inbox.dock.stillWaiting.session')).toBeTruthy();
    expect(done().getAttribute('aria-describedby')).toBeTruthy();
    cleanup();

    deck(approval);
    expect(screen.getByText('inbox.dock.stillWaiting.approval')).toBeTruthy();
    cleanup();

    deck(runItem());
    expect(screen.queryByText(/inbox\.dock\.stillWaiting/)).toBeNull();
    expect(done().getAttribute('aria-describedby')).toBeNull();
  });

  it('puts a waiting session away by its mark alone, never answering or stopping it', async () => {
    deck(waitingSession);
    fireEvent.click(done());
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls).toEqual([
      { call: 'InboxRepository.putMark', args: ['session:s-1:perm-a', 'done', undefined] },
    ]);
    expect(info).toHaveBeenCalledWith('inboxStillWaiting');
  });

  it('puts a pending bot approval away with E, neither approving nor denying it', async () => {
    deck(approval);
    act(() => {
      fireEvent.keyDown(document, { key: 'e' });
    });
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls).toEqual([
      { call: 'InboxRepository.putMark', args: ['approval:a-1', 'done', undefined] },
    ]);
    expect(info).toHaveBeenCalledWith('inboxStillWaiting');
  });

  it('says nothing more when what it puts away waits on nobody', async () => {
    deck(runItem());
    fireEvent.click(done());
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0]?.call).toBe('InboxRepository.putMark');
    expect(info).not.toHaveBeenCalled();
  });

  it('says nothing was done when the server refuses the mark', async () => {
    refuse = true;
    deck(waitingSession);
    fireEvent.click(done());
    await screen.findByRole('alert');
    expect(info).not.toHaveBeenCalled();
  });

  it('takes up a task an agent made, and touches no other source', async () => {
    deck(taskItem());
    fireEvent.click(done());
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls.map(({ call }) => call).sort()).toEqual([
      'InboxRepository.putMark',
      'TasksRepository.triage',
    ]);
  });

  // Two marks in flight share one mutation, whose per-call callbacks run for
  // the latest call only: the waiting card's notice rides on its own write.
  it('keeps the notice of a waiting card marked while another mark is in flight', async () => {
    held = [];
    const queue = held;
    const { result } = renderHook(() => useInboxMarks(), { wrapper: Providers });
    act(() => result.current.apply('done', waitingSession));
    act(() => result.current.apply('done', runItem()));
    await waitFor(() => expect(queue.length).toBe(2));
    await act(async () => {
      for (const answer of queue) answer();
    });
    await waitFor(() => expect(info).toHaveBeenCalledTimes(1));
    expect(info).toHaveBeenCalledWith('inboxStillWaiting');
  });
});
