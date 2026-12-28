import {
  BotConversationEntity,
  type BotFollowUpPage,
  type BotMessageEntity,
  BotRoutineEntity,
  type ListPageOf,
} from '@oppenheimer/frontend-consumer';
import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BotActivityPanel } from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-activity-panel';

/**
 * The activity panel draws each read as it lands and says nothing happened
 * only once all three (the chat, the follow-ups, the routines) have answered
 * with nothing. What breaks this: a read still on its way counted as an empty
 * one, so the panel says the bot has done nothing and then takes it back. The
 * reads run through the real queries; only the repository under them is given.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

const EMPTY = 'bots.chat.panel.feed.empty';
const FAILED = 'bots.chat.panel.loadFailed';

/** A request the API answered with a 500: with no status it reads as unreachable instead. */
const refused = () => Object.assign(new Error('down'), { status: 500 });

const NO_CHAT = new BotConversationEntity([], [], 0);
const CHAT = new BotConversationEntity(
  [
    {
      id: 'e1',
      turnId: null,
      role: 'event',
      content: '',
      event: { kind: 'dream', activity: 'dreamed' },
      createdAt: new Date(),
    } as unknown as BotMessageEntity,
  ],
  [],
  0,
);
const NO_FOLLOW_UPS: BotFollowUpPage = { followUps: [], total: 0 };
const FOLLOW_UPS: BotFollowUpPage = {
  followUps: [{ id: 'f1', target: 'the deploy', status: 'active', nextCheckAt: null }],
  total: 1,
};
const page = (items: BotRoutineEntity[]): ListPageOf<BotRoutineEntity> => ({
  items,
  total: items.length,
  page: 1,
  limit: 2,
  pages: 1,
});
const NO_ROUTINES = page([]);
const ROUTINES = page([
  new BotRoutineEntity(
    'r1',
    'bot-1',
    'Morning brief',
    '',
    'active',
    false,
    null,
    [],
    null,
    new Date(),
  ),
]);

interface Held<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

function held<T>(): Held<T> {
  let resolve: Held<T>['resolve'] = () => undefined;
  let reject: Held<T>['reject'] = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** The three reads, each held open until a spec answers it. */
let chat: Held<BotConversationEntity>;
let followUps: Held<BotFollowUpPage>;
let routines: Held<ListPageOf<BotRoutineEntity>>;
let queryClient: QueryClient;

const findFollowUps = vi.fn(() => followUps.promise);
const findRoutines = vi.fn(() => routines.promise);
const repository = { findConversation: () => chat.promise, findFollowUps, findRoutines };
const app = { container: { get: () => repository } } as unknown as OppenheimerApp;

/** Lets what was just settled reach the panel: the query client tells its readers on a timer. */
const settle = (answer: () => void) =>
  act(async () => {
    answer();
    await vi.advanceTimersByTimeAsync(50);
  });

beforeEach(() => {
  vi.useFakeTimers();
  chat = held();
  followUps = held();
  routines = held();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <BotActivityPanel botId="bot-1" onOpenFeed={() => undefined} />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('BotActivityPanel', () => {
  it('draws nothing while its reads are on their way', async () => {
    await settle(() => undefined);
    expect(screen.getByLabelText('bots.chat.panel.label').textContent).toBe('');
  });

  const lands = {
    chat: () => chat.resolve(NO_CHAT),
    followUps: () => followUps.resolve(NO_FOLLOW_UPS),
    routines: () => routines.resolve(NO_ROUTINES),
  };
  it.each([
    ['chat', 'followUps', 'routines'],
    ['chat', 'routines', 'followUps'],
    ['followUps', 'routines', 'chat'],
  ] as const)(
    'says nothing happened only once %s, %s and %s answered with nothing',
    async (a, b, c) => {
      await settle(lands[a]);
      expect(screen.queryByText(EMPTY)).toBeNull();
      await settle(lands[b]);
      expect(screen.queryByText(EMPTY)).toBeNull();
      await settle(lands[c]);
      expect(screen.getByText(EMPTY)).toBeTruthy();
    },
  );

  it('draws the follow-ups before the routines, and keeps them once those land', async () => {
    await settle(lands.chat);
    await settle(() => followUps.resolve(FOLLOW_UPS));
    expect(screen.getByText('the deploy')).toBeTruthy();
    await settle(() => routines.resolve(ROUTINES));
    expect(screen.getByText('the deploy')).toBeTruthy();
    expect(screen.getByText('Morning brief')).toBeTruthy();
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  it('draws the routines before the follow-ups, and keeps them once those land', async () => {
    await settle(lands.chat);
    await settle(() => routines.resolve(ROUTINES));
    expect(screen.getByText('Morning brief')).toBeTruthy();
    await settle(() => followUps.resolve(FOLLOW_UPS));
    expect(screen.getByText('Morning brief')).toBeTruthy();
    expect(screen.getByText('the deploy')).toBeTruthy();
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  it('draws the activity the chat holds while the other two are on their way', async () => {
    await settle(() => chat.resolve(CHAT));
    expect(screen.getByText('bots.chat.panel.activity')).toBeTruthy();
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  it('says the follow-ups failed beside the routines, and reads only them again', async () => {
    await settle(lands.chat);
    await settle(() => followUps.reject(refused()));
    expect(screen.getByRole('alert').textContent).toContain(FAILED);
    await settle(() => routines.resolve(ROUTINES));
    expect(screen.getByText('Morning brief')).toBeTruthy();
    expect(screen.queryByText(EMPTY)).toBeNull();

    followUps = held();
    await settle(() => fireEvent.click(screen.getByRole('button', { name: 'common.retry' })));
    await settle(() => followUps.resolve(FOLLOW_UPS));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('the deploy')).toBeTruthy();
    expect(findRoutines).toHaveBeenCalledTimes(1);
  });

  it('says the routines failed, and nothing of an empty bot while they are read again', async () => {
    await settle(lands.chat);
    await settle(lands.followUps);
    await settle(() => routines.reject(refused()));
    expect(screen.getByRole('alert').textContent).toContain(FAILED);
    expect(screen.queryByText(EMPTY)).toBeNull();

    routines = held();
    await settle(() => fireEvent.click(screen.getByRole('button', { name: 'common.retry' })));
    expect(screen.queryByText(EMPTY)).toBeNull();
    await settle(lands.routines);
    expect(screen.getByText(EMPTY)).toBeTruthy();
    expect(findFollowUps).toHaveBeenCalledTimes(1);
  });

  it('leaves a chat that failed to the chat beside it, never saying nothing happened', async () => {
    await settle(() => chat.reject(refused()));
    await settle(lands.followUps);
    await settle(lands.routines);
    expect(screen.queryByText(EMPTY)).toBeNull();
  });
});
