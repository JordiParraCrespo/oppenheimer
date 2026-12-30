import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MilestoneDialog } from '../dialogs/milestone/milestone';

/**
 * Edit milestone reads the milestone, and its project past the walk of every
 * project, by id. A regression drew the form before either answered: a failed
 * milestone read opened a New milestone form that would create a copy, and a
 * failed project read left the field on Choose project over the id it saves.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@oppenheimer/frontend-core/react', () => ({
  useErrorMessage: () => (_error: unknown, fallback: string) => ({ message: fallback }),
}));

const P_FAR = vi.hoisted(() => '00000000-0000-4000-8000-000000000001');
const state = vi.hoisted(() => ({
  milestoneFails: false,
  projectFails: false,
  /** The walk of the projects is still on its way. */
  walkPending: false,
  targetDate: null as string | null,
  projectId: P_FAR,
  refetch: vi.fn(),
  mutate: vi.fn(),
}));

const failed = (refetch: () => unknown) => ({
  data: undefined,
  isPending: false,
  isError: true,
  error: new Error('network down'),
  refetch,
});

vi.mock('@oppenheimer/frontend-consumer/react', () => {
  const writer = { mutate: state.mutate, isPending: false, error: null };
  const walk = { data: [{ id: 'p-near', name: 'Near' }] };
  const picker = {
    items: [],
    search: () => {},
    query: '',
    loading: false,
    more: 0,
    failed: null,
    retry: () => {},
  };
  return {
    useCreateMilestone: () => writer,
    useUpdateMilestone: () => writer,
    useDeleteMilestone: () => writer,
    useProjects: () => (state.walkPending ? { data: undefined, isPending: true } : walk),
    useProjectPicker: () => picker,
    useMilestone: (id: string | undefined) =>
      id === undefined
        ? { data: undefined, isPending: true, isError: false }
        : state.milestoneFails
          ? failed(state.refetch)
          : {
              data: {
                id,
                name: 'Launch',
                projectId: state.projectId,
                startDate: null,
                targetDate: state.targetDate,
              },
              isPending: false,
            },
    useProject: (id: string | undefined) =>
      id === P_FAR && state.projectFails
        ? failed(state.refetch)
        : { data: id === P_FAR ? { id, name: 'Far', isUnassigned: false } : undefined },
  };
});

afterEach(() => {
  cleanup();
  state.milestoneFails = false;
  state.projectFails = false;
  state.walkPending = false;
  state.targetDate = null;
  state.projectId = P_FAR;
  state.refetch.mockClear();
  state.mutate.mockClear();
});

function open() {
  render(<MilestoneDialog milestoneId="m-1" onClose={vi.fn()} onDeleted={vi.fn()} />);
}

describe('Edit milestone when a read by id fails', () => {
  it('says the milestone did not load, rather than opening a New milestone form', () => {
    state.milestoneFails = true;
    open();
    expect(screen.queryByText('tasks.milestone.add')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refetch).toHaveBeenCalled();
  });

  it('says its project past the walk did not load, rather than Choose project', () => {
    state.projectFails = true;
    open();
    expect(screen.queryByText('tasks.dialog.chooseProject')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refetch).toHaveBeenCalled();
  });
});

/**
 * Regressions: a refetch reset the name being typed, and Save sent the whole
 * form, which put the old end back over the one someone else had set.
 */
describe('A milestone that changes while its dialog is open', () => {
  const name = () => screen.getByLabelText<HTMLInputElement>('tasks.milestone.name');

  it('keeps the name being typed, and sends only the name', async () => {
    const dialog = () => (
      <MilestoneDialog milestoneId="m-1" onClose={vi.fn()} onDeleted={vi.fn()} />
    );
    const { rerender } = render(dialog());
    fireEvent.change(name(), { target: { value: 'Launch day' } });
    state.targetDate = '2027-01-15';
    rerender(dialog());
    expect(name().value).toBe('Launch day');

    fireEvent.click(screen.getByText('tasks.dialog.save'));
    await waitFor(() =>
      expect(state.mutate).toHaveBeenCalledWith({ id: 'm-1', input: { name: 'Launch day' } }),
    );
  });

  it('says when the project it was moved to did not load, beside the name being typed', () => {
    const dialog = () => (
      <MilestoneDialog milestoneId="m-1" onClose={vi.fn()} onDeleted={vi.fn()} />
    );
    state.projectId = 'p-near';
    const { rerender } = render(dialog());
    fireEvent.change(name(), { target: { value: 'Launch day' } });
    state.projectId = P_FAR;
    state.projectFails = true;
    rerender(dialog());
    expect(name().value).toBe('Launch day');
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(state.refetch).toHaveBeenCalled();
  });

  it('starts a new one on the first project once the walk answers, and keeps its name', () => {
    state.walkPending = true;
    const dialog = () => <MilestoneDialog onClose={vi.fn()} onDeleted={vi.fn()} />;
    const { rerender } = render(dialog());
    fireEvent.change(name(), { target: { value: 'Launch day' } });
    state.walkPending = false;
    rerender(dialog());
    expect(screen.getByRole('button', { name: 'tasks.dialog.project' }).textContent).toContain(
      'Near',
    );
    expect(name().value).toBe('Launch day');
  });
});

/** Regression: the confirm opened over the form, two modals and two scrims deep. */
describe('Edit milestone, Delete pressed', () => {
  it('asks in place of the form, and Cancel brings back what was typed', async () => {
    open();
    const name = () => screen.getByLabelText<HTMLInputElement>('tasks.milestone.name');
    fireEvent.change(name(), { target: { value: 'Launch day' } });
    fireEvent.click(screen.getByRole('button', { name: 'tasks.milestone.delete' }));

    const confirm = await screen.findByRole('alertdialog');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(within(confirm).getByRole('button', { name: 'common.cancel' }));

    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(name().value).toBe('Launch day');
    expect(state.mutate).not.toHaveBeenCalled();
  });
});
