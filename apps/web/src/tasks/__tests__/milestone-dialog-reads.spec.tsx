import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

const state = vi.hoisted(() => ({
  milestoneFails: false,
  projectFails: false,
  refetch: vi.fn(),
}));

const failed = (refetch: () => unknown) => ({
  data: undefined,
  isPending: false,
  isError: true,
  error: new Error('network down'),
  refetch,
});

vi.mock('@oppenheimer/frontend-consumer/react', () => {
  const writer = { mutate: vi.fn(), isPending: false, error: null };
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
    useProjects: () => walk,
    useProjectPicker: () => picker,
    useMilestone: (id: string | undefined) =>
      id === undefined
        ? { data: undefined, isPending: true, isError: false }
        : state.milestoneFails
          ? failed(state.refetch)
          : {
              data: { id, name: 'Launch', projectId: 'p-far', startDate: null, targetDate: null },
              isPending: false,
            },
    useProject: (id: string | undefined) =>
      id === 'p-far' && state.projectFails
        ? failed(state.refetch)
        : { data: id === 'p-far' ? { id, name: 'Far', isUnassigned: false } : undefined },
  };
});

afterEach(() => {
  cleanup();
  state.milestoneFails = false;
  state.projectFails = false;
  state.refetch.mockClear();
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
