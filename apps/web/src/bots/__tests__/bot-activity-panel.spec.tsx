import {
  BotConversationEntity,
  type BotFollowUpPage,
  type BotMessageEntity,
  BotRoutineEntity,
  type ListPageOf,
  type SessionEntity,
} from '@oppenheimer/frontend-consumer';
import { sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotPanelActivity } from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-panel-activity';

/**
 * The activity panel draws each read as it lands and says nothing happened
 * only once all three (the chat, the sessions, the follow-ups) have answered
 * with nothing. The scheduled tasks are a section of their own, said whole by
 * their own read. What breaks this: a read still on its way counted as an empty
 * one, so the panel says the bot has done nothing and then takes it back. The
 * reads run through the real queries; only the repository under them is given.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => undefined,
  Link: ({ to, params, ...props }: { to: string; params: { botId: string } }) => (
    <a href={to.replace('$botId', params.botId)} {...props} />
  ),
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

/** The reads, each held open until a spec answers it. */
let chat: Held<BotConversationEntity>;
let followUps: Held<BotFollowUpPage>;
let routines: Held<ListPageOf<BotRoutineEntity>>;
let sessions: Held<SessionEntity[]>;
let queryClient: QueryClient;
const onOpenSession = vi.fn();

const findFollowUps = vi.fn(() => followUps.promise);
const findRoutines = vi.fn(() => routines.promise);
const repository = { findConversation: () => chat.promise, findFollowUps, findRoutines };
const app = kernelResolving((token) =>
  token === 'ErrorReportingService'
    ? { capture: () => undefined }
    : { ...repository, findAll: () => sessions.promise },
);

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
  sessions = held();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <BotPanelActivity
          botId="bot-1"
          onOpenFeed={() => undefined}
          onOpenSession={onOpenSession}
          onAskInChat={() => undefined}
        />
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

describe('BotPanelActivity', () => {
  it('draws only the tasks’ heading while its reads are on their way', async () => {
    await settle(() => undefined);
    expect(document.body.textContent).toBe('bots.chat.panel.tasks.title');
  });

  const lands = {
    chat: () => chat.resolve(NO_CHAT),
    followUps: () => followUps.resolve(NO_FOLLOW_UPS),
    routines: () => routines.resolve(NO_ROUTINES),
    sessions: () => sessions.resolve([]),
  };
  it.each([
    ['chat', 'sessions', 'followUps'],
    ['followUps', 'chat', 'sessions'],
    ['sessions', 'followUps', 'chat'],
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
    expect(screen.getByText('bots.chat.panel.latest')).toBeTruthy();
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

  it('says the tasks failed in their own place, and leaves the rest as it is', async () => {
    await settle(lands.chat);
    await settle(() => followUps.resolve(FOLLOW_UPS));
    await settle(() => routines.reject(refused()));
    expect(screen.getByRole('alert').textContent).toContain('bots.chat.panel.tasks.loadFailed');
    expect(screen.getByText('the deploy')).toBeTruthy();

    routines = held();
    await settle(() => fireEvent.click(screen.getByRole('button', { name: 'common.retry' })));
    await settle(() => routines.resolve(ROUTINES));
    expect(screen.getByText('Morning brief')).toBeTruthy();
    expect(findFollowUps).toHaveBeenCalledTimes(1);
  });

  it('leaves a chat that failed to the chat beside it, never saying nothing happened', async () => {
    await settle(() => chat.reject(refused()));
    await settle(lands.followUps);
    await settle(lands.routines);
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  // What breaks this: another bot's sessions listed as this one's, the one that
  // waits on the reader under the ones that do not, or a row that opens nothing.
  it('lists the bot’s own sessions, the one that needs you first, each opening beside', async () => {
    await settle(() =>
      sessions.resolve([
        sessionEntity({ id: 'at-work', botId: 'bot-1', state: 'working' }),
        sessionEntity({ id: 'another-bot', botId: 'bot-2', state: 'working' }),
        sessionEntity({ id: 'waits', botId: 'bot-1', state: 'waiting-on-you' }),
      ]),
    );
    expect(screen.queryByText('another-bot')).toBeNull();
    const rows = screen.getAllByRole('button').filter((row) => row.querySelector('[title]'));
    expect(rows.map((row) => row.querySelector('[title]')?.textContent)).toEqual([
      'waits',
      'at-work',
    ]);
    fireEvent.click(rows[0] as HTMLElement);
    expect(onOpenSession).toHaveBeenCalledWith('waits');
  });

  it('says the sessions failed, never that the bot did nothing', async () => {
    await settle(lands.chat);
    await settle(lands.followUps);
    await settle(lands.routines);
    await settle(() => sessions.reject(refused()));
    expect(screen.getByRole('alert').textContent).toContain(FAILED);
    expect(screen.queryByText(EMPTY)).toBeNull();
  });
});
