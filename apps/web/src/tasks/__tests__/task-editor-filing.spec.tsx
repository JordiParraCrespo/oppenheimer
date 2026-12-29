import type { MilestoneEntity } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TaskEditor } from '../dialogs/task/task-editor';

/**
 * A task added from a board filtered to a milestone is filed under it and
 * its project. The milestone filter can name one past the walk of the
 * milestones (past a thousand, or past a page that failed): a regression
 * looked it up in that walk only, so the new task had no project and could
 * not be saved, and picking a project by hand cleared the milestone.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useErrorMessage: () => (_error: unknown, fallback: string) => ({ message: fallback }),
}));

const { P_FAR, M_FAR, P_NEAR, M_NEAR, P_NONE, M_PAST, P_FOUND } = vi.hoisted(() => ({
  P_FAR: '00000000-0000-4000-8000-000000000001',
  M_FAR: '00000000-0000-4000-8000-000000000002',
  P_NEAR: '00000000-0000-4000-8000-000000000003',
  M_NEAR: '00000000-0000-4000-8000-000000000004',
  P_NONE: '00000000-0000-4000-8000-000000000005',
  M_PAST: '00000000-0000-4000-8000-000000000006',
  P_FOUND: '00000000-0000-4000-8000-000000000007',
}));

const FAR = vi.hoisted(
  (): MilestoneEntity => ({
    id: M_FAR,
    projectId: P_FAR,
    name: 'Far milestone',
    startDate: null,
    targetDate: null,
    doneCount: 0,
    totalCount: 1,
    createdAt: new Date('2026-10-15T09:00:00Z'),
    percent: 0,
    isComplete: false,
  }),
);

const state = vi.hoisted(() => ({
  create: vi.fn(),
  far: FAR,
  farPending: false,
  /** Whether the walk of the projects reached Unassigned, the oldest. */
  walkHasUnassigned: true,
  /** The read of Unassigned by its address name is still on its way. */
  unassignedPending: false,
  /** The projects the milestone field's search was narrowed to. */
  milestoneScopes: [] as (readonly string[] | undefined)[],
  /** The read of the filter's milestone by id failed. */
  farFailed: false,
  refetchMilestone: vi.fn(),
  /** The read by id of the project the board is filtered to, past the walk, failed. */
  projectFails: false,
  refetchProject: vi.fn(),
  /** The read of Unassigned by its address name failed. */
  unassignedFailed: false,
  refetchUnassigned: vi.fn(),
  /** The task the dialog edits, or none for a new one. */
  task: undefined as unknown,
}));

const writer = () => ({ mutate: state.create, isPending: false, error: null });

vi.mock('../dialogs/task/task-worked-by-row', () => ({ TaskWorkedByRow: () => null }));
vi.mock('../dialogs/task/task-sessions-row/task-sessions-row', () => ({
  TaskSessionsRow: () => null,
}));

vi.mock('@oppenheimer/frontend-consumer/react', async () => {
  const { useState } = await import('react');
  const { ProjectEntity } = await import('@oppenheimer/frontend-consumer');
  const at = new Date('2026-10-15T09:00:00Z');
  const project = (id: string, name: string, isUnassigned = false) =>
    new ProjectEntity(id, name, name.toLowerCase(), isUnassigned, null, null, [], at, at);
  return {
    useCreateTask: () => writer(),
    useUpdateTask: () => writer(),
    useDeleteTask: () => writer(),
    useVoiceDictation: () => ({ available: false, transcribe: async () => null }),
    useSuspenseTaskDialog: () => ({
      task: state.task,
      projects: [
        ...(state.walkHasUnassigned ? [project(P_NONE, 'Unassigned', true)] : []),
        project(P_NEAR, 'Near'),
      ],
      milestones: [{ id: M_NEAR, name: 'Near milestone', projectId: P_NEAR }],
      error: null,
    }),
    useProject: (id: string | undefined) =>
      state.projectFails && id === P_FOUND
        ? {
            data: undefined,
            isPending: false,
            isError: true,
            error: new Error('network down'),
            refetch: state.refetchProject,
          }
        : {
            data:
              id === P_FAR
                ? project(P_FAR, 'Far project')
                : id === P_NONE
                  ? project(P_NONE, 'Unassigned', true)
                  : undefined,
          },
    useProjectsBySlugs: (slugs: string[]) =>
      state.unassignedFailed && slugs.includes('unassigned')
        ? {
            data: undefined,
            isPlaceholderData: false,
            isFetching: false,
            isError: true,
            error: new Error('network down'),
            refetch: state.refetchUnassigned,
          }
        : slugs.includes('unassigned') && !state.unassignedPending
          ? {
              data: [project(P_NONE, 'Unassigned', true)],
              isPlaceholderData: false,
              isFetching: false,
            }
          : { data: undefined, isPlaceholderData: false, isFetching: slugs.length > 0 },
    useMilestone: (id: string | undefined) =>
      state.farFailed && id === M_FAR
        ? {
            data: undefined,
            isPending: false,
            isError: true,
            error: new Error('network down'),
            refetch: state.refetchMilestone,
          }
        : id === M_FAR && !state.farPending
          ? { data: state.far, isPending: false }
          : { data: undefined, isPending: id !== undefined },
    // The API's milestones of the project searched: one past the walk of the milestones.
    useMilestonePicker: (projectIds?: readonly string[]) => {
      state.milestoneScopes.push(projectIds);
      return {
        items: projectIds?.includes(P_NEAR)
          ? [{ id: M_PAST, name: 'Past the walk', projectId: P_NEAR }]
          : [],
        search: vi.fn(),
        query: '',
        loading: false,
        more: 0,
        failed: null,
        retry: vi.fn(),
      };
    },
    // The API's project search: with something typed, the one project past the walk that matches.
    useProjectPicker: () => {
      const [query, search] = useState('');
      return {
        items:
          query && 'far found'.includes(query.toLowerCase()) ? [project(P_FOUND, 'Far found')] : [],
        search,
        query,
        loading: false,
        more: 0,
        failed: null,
        retry: vi.fn(),
      };
    },
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.farPending = false;
  state.farFailed = false;
  state.unassignedFailed = false;
  state.projectFails = false;
  state.walkHasUnassigned = true;
  state.unassignedPending = false;
  state.milestoneScopes = [];
  state.task = undefined;
});

function open() {
  render(
    <TaskEditor
      filter={{ milestoneId: M_FAR }}
      onClose={vi.fn()}
      onDelete={vi.fn()}
      onStartSession={vi.fn()}
    />,
  );
}

describe('TaskEditor: a new task on a board filtered to a milestone', () => {
  it('files it under a milestone past the walk, and its project', async () => {
    open();
    fireEvent.change(screen.getByLabelText('tasks.dialog.titleLabel'), {
      target: { value: 'Ship it' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'tasks.dialog.add' }));

    await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
    expect(state.create.mock.calls[0]?.[0]).toMatchObject({
      title: 'Ship it',
      projectId: P_FAR,
      milestoneId: M_FAR,
    });
  });

  it('names the milestone’s project, which may be past the walk of every project', () => {
    open();
    expect(screen.getByText('Far project')).toBeTruthy();
  });

  it('says when the milestone cannot be read, rather than filing the task elsewhere', () => {
    // A regression drew the form as if the board had no milestone filter.
    state.farFailed = true;
    open();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refetchMilestone).toHaveBeenCalled();
  });

  it('waits for the milestone before drawing the form', () => {
    state.farPending = true;
    open();
    expect(screen.queryByLabelText('tasks.dialog.titleLabel')).toBeNull();
  });
});

/**
 * With no filter a new task files under Unassigned, the workspace's oldest
 * project, which the walk of the projects (newest first) may stop before: a
 * regression read it from the walk alone, so the task had no project and
 * Add did nothing.
 */
describe('TaskEditor: a new task on an unfiltered board', () => {
  function openUnfiltered() {
    render(<TaskEditor onClose={vi.fn()} onDelete={vi.fn()} onStartSession={vi.fn()} />);
  }

  it('files it under Unassigned when the walk stopped before it', async () => {
    state.walkHasUnassigned = false;
    openUnfiltered();
    fireEvent.change(screen.getByLabelText('tasks.dialog.titleLabel'), {
      target: { value: 'Ship it' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'tasks.dialog.add' }));

    await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
    expect(state.create.mock.calls[0]?.[0]).toMatchObject({ projectId: P_NONE });
  });

  it('waits for Unassigned before drawing the form', () => {
    state.walkHasUnassigned = false;
    state.unassignedPending = true;
    openUnfiltered();
    expect(screen.queryByLabelText('tasks.dialog.titleLabel')).toBeNull();
  });

  it('says when the filter’s project past the walk cannot be read, rather than Choose project', () => {
    state.projectFails = true;
    render(
      <TaskEditor
        filter={{ projectIds: [P_FOUND] }}
        onClose={vi.fn()}
        onDelete={vi.fn()}
        onStartSession={vi.fn()}
      />,
    );
    expect(screen.queryByText('tasks.dialog.chooseProject')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refetchProject).toHaveBeenCalled();
  });

  it('says when Unassigned cannot be read, rather than opening with no project', () => {
    state.walkHasUnassigned = false;
    state.unassignedFailed = true;
    openUnfiltered();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refetchUnassigned).toHaveBeenCalled();
  });
});

/**
 * The Milestone field offered only the walk of the milestones, so a milestone
 * past it (past a thousand, or a later page failed) could not be picked. It
 * searches the API within the project picked above.
 */
describe('TaskEditor: the Milestone field', () => {
  it('offers the API’s milestones of the project, and saves one past the walk', async () => {
    render(
      <TaskEditor
        filter={{ projectIds: [P_NEAR] }}
        onClose={vi.fn()}
        onDelete={vi.fn()}
        onStartSession={vi.fn()}
      />,
    );
    expect(state.milestoneScopes.at(-1)).toEqual([P_NEAR]);
    fireEvent.change(screen.getByLabelText('tasks.dialog.titleLabel'), {
      target: { value: 'Ship it' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'tasks.dialog.milestone' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Past the walk' }));
    fireEvent.click(screen.getByRole('button', { name: 'tasks.dialog.add' }));

    await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
    expect(state.create.mock.calls[0]?.[0]).toMatchObject({
      projectId: P_NEAR,
      milestoneId: M_PAST,
    });
  });
});

/**
 * The Project field searches the API, so it can pick a project past the walk
 * of every project. A regression named the field from the walk and the
 * search's answer only: once the search cleared, the field said Choose
 * project while the form still filed the task under the hidden pick.
 */
describe('TaskEditor: the Project field', () => {
  it('keeps naming a project picked from the search once the search clears', async () => {
    render(<TaskEditor onClose={vi.fn()} onDelete={vi.fn()} onStartSession={vi.fn()} />);
    const field = screen.getByRole('button', { name: 'tasks.dialog.project' });
    fireEvent.click(field);
    fireEvent.change(await screen.findByPlaceholderText('common.search.projects'), {
      target: { value: 'far' },
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Far found' }));

    fireEvent.click(field);
    fireEvent.change(await screen.findByPlaceholderText('common.search.projects'), {
      target: { value: '' },
    });
    await waitFor(() => expect(field.textContent).toContain('Far found'));
  });
});

/**
 * An existing task can be filed under a milestone or a project past the walk.
 * Regressions drew its Milestone field as None when the milestone's own read
 * failed, with no retry, and its Project field as Choose project when it was
 * Unassigned past the walk: either way the form still held, and saved, the id.
 */
describe('TaskEditor: editing a task filed past the walk', () => {
  const T = '00000000-0000-4000-8000-000000000008';
  function edit(fields: { projectId: string; milestoneId: string | null }) {
    state.task = {
      id: T,
      title: 'Ship it',
      notes: '',
      status: 'todo',
      dueDate: null,
      dueTime: null,
      focusDate: null,
      priority: null,
      isDone: false,
      offTodo: false,
      ...fields,
    };
    render(<TaskEditor taskId={T} onClose={vi.fn()} onDelete={vi.fn()} onStartSession={vi.fn()} />);
  }

  it('says when its milestone cannot be read, rather than None', () => {
    state.farFailed = true;
    edit({ projectId: P_FAR, milestoneId: M_FAR });
    expect(screen.queryByLabelText('tasks.dialog.titleLabel')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refetchMilestone).toHaveBeenCalled();
  });

  it('waits for its milestone before drawing the form', () => {
    state.farPending = true;
    edit({ projectId: P_FAR, milestoneId: M_FAR });
    expect(screen.queryByLabelText('tasks.dialog.titleLabel')).toBeNull();
  });

  it('names Unassigned when the walk stopped before it', () => {
    state.walkHasUnassigned = false;
    edit({ projectId: P_NONE, milestoneId: null });
    expect(screen.getByRole('button', { name: 'tasks.dialog.project' }).textContent).toContain(
      'tasks.sidebar.unassigned',
    );
  });
});

/**
 * A task open in the dialog while someone else, a bot included, edits it.
 * Regressions: each refetch reset what was being typed, Save sent the whole
 * form and put the old notes back, and a task refiled elsewhere took the form
 * away while its new milestone was read.
 */
describe('TaskEditor: a task that changes while it is open', () => {
  const onClose = vi.fn();
  const editor = () => (
    <TaskEditor taskId="t-1" onClose={onClose} onDelete={vi.fn()} onStartSession={vi.fn()} />
  );
  const task = (fields: object = {}) => ({
    id: 't-1',
    title: 'Ship it',
    notes: 'Old notes',
    status: 'todo',
    projectId: P_NEAR,
    milestoneId: null,
    dueDate: null,
    dueTime: null,
    focusDate: null,
    priority: null,
    isDone: false,
    offTodo: false,
    ...fields,
  });
  const title = () => screen.getByLabelText<HTMLInputElement>('tasks.dialog.titleLabel');
  const notes = () => screen.getByLabelText<HTMLTextAreaElement>('tasks.dialog.notesLabel');
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'tasks.dialog.save' }));

  it('keeps the title being typed, and sends only the title', async () => {
    state.task = task();
    const { rerender } = render(editor());
    fireEvent.change(title(), { target: { value: 'Ship it today' } });
    state.farPending = true;
    state.task = task({ notes: 'New notes', milestoneId: M_FAR, projectId: P_FAR });
    rerender(editor());
    expect(title().value).toBe('Ship it today');
    expect(notes().value).toBe('New notes');

    save();
    await waitFor(() =>
      expect(state.create).toHaveBeenCalledWith({ id: 't-1', input: { title: 'Ship it today' } }),
    );
  });

  it('says when the milestone it was moved to cannot be read, beside the title being typed', () => {
    state.task = task();
    const { rerender } = render(editor());
    fireEvent.change(title(), { target: { value: 'Ship it today' } });
    state.farFailed = true;
    state.task = task({ milestoneId: M_FAR, projectId: P_FAR });
    rerender(editor());
    expect(title().value).toBe('Ship it today');
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refetchMilestone).toHaveBeenCalled();
  });

  // A task opened again draws the copy read last time, and the newer one lands just after.
  it('adds to the notes as they are now, not as they were cached', async () => {
    state.task = task();
    const { rerender } = render(editor());
    state.task = task({ notes: 'New notes' });
    rerender(editor());
    fireEvent.change(notes(), { target: { value: `${notes().value} and mine` } });

    save();
    await waitFor(() =>
      expect(state.create).toHaveBeenCalledWith({
        id: 't-1',
        input: { notes: 'New notes and mine' },
      }),
    );
  });

  it('keeps the project a milestone was picked in when the task is moved elsewhere', async () => {
    state.task = task({ projectId: P_NEAR });
    const { rerender } = render(editor());
    fireEvent.click(screen.getByRole('button', { name: 'tasks.dialog.milestone' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Past the walk' }));
    state.task = task({ projectId: P_FAR });
    rerender(editor());
    expect(screen.getByRole('button', { name: 'tasks.dialog.project' }).textContent).toContain(
      'Near',
    );

    save();
    await waitFor(() =>
      expect(state.create).toHaveBeenCalledWith({
        id: 't-1',
        input: { projectId: P_NEAR, milestoneId: M_PAST },
      }),
    );
  });

  it('leaves a due date cleared elsewhere cleared when only the notes were edited', async () => {
    state.task = task({ dueDate: '2026-12-30', dueTime: null });
    const { rerender } = render(editor());
    fireEvent.change(notes(), { target: { value: 'Mine' } });
    state.task = task({ dueDate: null, dueTime: null });
    rerender(editor());
    save();
    await waitFor(() =>
      expect(state.create).toHaveBeenCalledWith({ id: 't-1', input: { notes: 'Mine' } }),
    );
  });

  it('takes it off To do with a day someone gave it meanwhile', async () => {
    state.task = task();
    const { rerender } = render(editor());
    fireEvent.click(screen.getByRole('button', { name: 'tasks.todo.removeTitle' }));
    state.task = task({ focusDate: '2026-12-24' });
    rerender(editor());

    save();
    await waitFor(() =>
      expect(state.create).toHaveBeenCalledWith({
        id: 't-1',
        input: { focusDate: null, offTodo: true },
      }),
    );
  });

  it('closes without a request when nothing was changed', async () => {
    state.task = task();
    render(editor());
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(state.create).not.toHaveBeenCalled();
  });
});
