import { BotRoutineEntity } from '@oppenheimer/frontend-consumer';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotPanelTasks } from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-panel-tasks/bot-panel-tasks';

/**
 * The scheduled tasks in the bot's panel, changed where they are listed. What
 * breaks this: a button that acts on another task, a pause that sends the
 * state it is in, a second run started over one still going, a failure nobody
 * is told of, or the focus lost with the row that was deleted.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${Object.values(values).join(' ')}` : key,
    i18n: { resolvedLanguage: 'en' },
  }),
}));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => undefined }));

const NOW = new Date('2027-01-02T09:00:00Z');
const TASKS = 'bots.chat.panel.tasks';
const task = (
  id: string,
  {
    status = 'active' as BotRoutineEntity['status'],
    paused = false,
    nextRunAt = null as Date | null,
    triggers = [] as BotRoutineEntity['triggers'],
    recentRuns = [] as BotRoutineEntity['recentRuns'],
    pausedReason = null as BotRoutineEntity['pausedReason'],
  } = {},
) =>
  new BotRoutineEntity(
    id,
    'bot-1',
    id,
    'Go.',
    status,
    paused,
    nextRunAt,
    triggers,
    null,
    NOW,
    null,
    recentRuns,
    pausedReason,
  );

let held: BotRoutineEntity[];
const findRoutines = vi.fn(async (_id: string, query?: { page?: number }) => ({
  items: held.slice(((query?.page ?? 1) - 1) * 25, (query?.page ?? 1) * 25),
  total: held.length,
  page: query?.page ?? 1,
  limit: 25,
  pages: Math.max(1, Math.ceil(held.length / 25)),
}));
const findGmailConnections = vi.fn(async () => []);
const setRoutineEnabled = vi.fn(async () => undefined);
const runRoutine = vi.fn(async () => undefined);
const deleteRoutine = vi.fn(async (_id: string, routineId: string) => {
  held = held.filter((one) => one.id !== routineId);
});
const app = kernelResolving((token) =>
  token === 'BotsRepository'
    ? {
        findRoutines,
        setRoutineEnabled,
        runRoutine,
        deleteRoutine,
      }
    : { capture: () => undefined, findConnections: findGmailConnections },
);
const onAskInChat = vi.fn();
let queryClient: QueryClient;
const open = async (name: string) =>
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  held = [task('brief'), task('sweep', { paused: true })];
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <BotPanelTasks botId="bot-1" onAskInChat={onAskInChat} />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.clearAllMocks();
});

describe('BotPanelTasks', () => {
  it('opens one task at a time, and folds it on a second press', async () => {
    await open('brief');
    await open('sweep');
    expect(screen.getByRole('button', { name: /^brief/ }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(screen.getAllByRole('button', { name: 'bots.settings.routines.run' })).toHaveLength(1);
    await open('sweep');
    expect(screen.queryByRole('button', { name: 'bots.settings.routines.run' })).toBeNull();
  });

  it('pauses the one that runs, and resumes the one that is paused', async () => {
    await open('brief');
    press('bots.settings.routines.pause');
    await waitFor(() => expect(setRoutineEnabled).toHaveBeenCalledWith('bot-1', 'brief', false));
    await open('sweep');
    press('bots.settings.routines.resume');
    await waitFor(() => expect(setRoutineEnabled).toHaveBeenLastCalledWith('bot-1', 'sweep', true));
  });

  it('runs a paused one now, and not one that is running', async () => {
    await open('sweep');
    press('bots.settings.routines.run');
    await waitFor(() => expect(runRoutine.mock.calls[0]?.slice(0, 2)).toEqual(['bot-1', 'sweep']));
    held = [task('brief', { status: 'running' })];
    await queryClient.invalidateQueries();
    await open('brief');
    await screen.findByText('bots.settings.routines.running');
    const run = screen.getByRole('button', { name: 'bots.settings.routines.run' });
    expect(run.getAttribute('aria-disabled')).toBe('true');
  });

  it('asks for each run on its own, and says when one could not start', async () => {
    let started = () => {};
    runRoutine.mockImplementationOnce(
      () =>
        new Promise<undefined>((resolve) => {
          started = () => resolve(undefined);
        }),
    );
    await open('brief');
    press('bots.settings.routines.run');
    await waitFor(() => expect(runRoutine).toHaveBeenCalledTimes(1));
    const run = screen.getByRole('button', { name: 'bots.settings.routines.run' });
    run.focus();
    expect(run.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('bots.settings.routines.running')).toBeTruthy();
    expect(document.activeElement).toBe(run);
    started();
    runRoutine.mockRejectedValueOnce(Object.assign(new Error('down'), { status: 500 }));
    await waitFor(() => expect(run.getAttribute('aria-disabled')).not.toBe('true'));
    press('bots.settings.routines.run');
    expect((await screen.findByRole('alert')).textContent).toContain(`${TASKS}.runFailed`);
    const keys = (runRoutine.mock.calls as unknown[][]).map((call) => call[2]);
    expect(new Set(keys).size).toBe(2);
  });

  // Breaks if a press with the connection down waits, and runs or deletes whenever it is back.
  it('says at once that it could not with the connection down, and sends nothing later', async () => {
    await open('brief');
    runRoutine.mockRejectedValueOnce(new Error('down'));
    onlineManager.setOnline(false);
    try {
      press('bots.settings.routines.run');
      expect(await screen.findByRole('alert')).toBeTruthy();
    } finally {
      onlineManager.setOnline(true);
    }
    expect(runRoutine).toHaveBeenCalledTimes(1);
  });

  it('says under the task that a change failed', async () => {
    setRoutineEnabled.mockRejectedValueOnce(Object.assign(new Error('down'), { status: 500 }));
    await open('brief');
    press('bots.settings.routines.pause');
    expect((await screen.findByRole('alert')).textContent).toContain(`${TASKS}.changeFailed`);
  });

  it('asks before a delete, then puts the focus on the way to a new one', async () => {
    await open('brief');
    press(`${TASKS}.delete`);
    const confirm = await screen.findByRole('alertdialog');
    expect(deleteRoutine).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: `${TASKS}.deleteConfirm` }));
    await waitFor(() => expect(screen.queryByText('brief')).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: `${TASKS}.new` })),
    );
  });

  it('starts a new one, and a change of when one runs, in the chat', async () => {
    await screen.findByText('brief');
    press(`${TASKS}.new`);
    expect(onAskInChat).toHaveBeenLastCalledWith(`${TASKS}.newPrompt`);
    await open('brief');
    press(`${TASKS}.edit`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'bots.settings.routines.dialog.askInChat' }),
    );
    expect(onAskInChat).toHaveBeenLastCalledWith('bots.settings.routines.editPrompt brief');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says there are none, with the way to the first', async () => {
    held = [];
    await queryClient.invalidateQueries();
    expect(await screen.findByText(`${TASKS}.empty`)).toBeTruthy();
    expect(screen.getByRole('button', { name: `${TASKS}.title` })).toBeTruthy();
    expect(screen.getByRole('button', { name: `${TASKS}.new` })).toBeTruthy();
  });

  it('says all it has to once open: why it stopped, its mail, its runs and when it runs next', async () => {
    const mail = { source: 'gmail', id: 't1', event: 'mail_received', query: null } as const;
    const run = { id: 'run-1', skipReason: null, report: null, createdAt: NOW };
    held = [
      task('answer', {
        paused: true,
        pausedReason: 'slack_access_lost',
        triggers: [{ ...mail, connectionId: 'c1' }],
        recentRuns: [
          { ...run, status: 'failed', notice: 'sent' },
          { ...run, id: 'run-2', status: 'failed', notice: null },
        ],
      }),
      task('brief', { nextRunAt: new Date('2027-01-03T09:00:00Z') }),
    ];
    await queryClient.invalidateQueries();
    await open('brief');
    expect(screen.getByText(new RegExp(`^${TASKS}.next `))).toBeTruthy();
    expect(findGmailConnections).not.toHaveBeenCalled();
    await open('answer');
    expect(screen.queryByText(new RegExp(`^${TASKS}.next `))).toBeNull();
    expect(screen.getByText(/slack/i, { selector: 'p' })).toBeTruthy();
    expect(await screen.findByText('bots.settings.routines.health.gmail')).toBeTruthy();
    expect(screen.getByText('bots.settings.routines.recent')).toBeTruthy();
    expect(screen.getAllByTitle(/outcome\.failed/).map((line) => line.title)).toEqual([
      'bots.settings.routines.outcome.failed · bots.settings.routines.notice.sent',
      'bots.settings.routines.outcome.failed',
    ]);
    expect(screen.getByRole('button', { name: /^answer/ }).textContent).toContain(
      'bots.settings.routines.gmail',
    );
  });

  it('counts them all, and reaches the ones past the first page', async () => {
    held = Array.from({ length: 26 }, (_, index) => task(`task-${index}.`));
    await queryClient.invalidateQueries();
    expect(await screen.findByText(`${TASKS}.count 26`)).toBeTruthy();
    expect(screen.queryByText('task-25.')).toBeNull();
    press(`${TASKS}.more`);
    expect(await screen.findByText('task-25.')).toBeTruthy();
  });
});
