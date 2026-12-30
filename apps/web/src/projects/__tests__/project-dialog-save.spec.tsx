import { ProjectEntity } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectEditorDialog } from '../dialogs/project/project-editor/project-editor';

/**
 * What Save sends from a dialog left open while someone else edits the
 * project: the refetch hands the dialog the newer project, and only what this
 * person changed may be written over it.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('../dialogs/project/project-editor/project-repositories-field', () => ({
  ProjectRepositoriesField: () => null,
}));
vi.mock('../dialogs/project/project-editor/project-cloned-field', () => ({
  ProjectClonedField: () => null,
}));
vi.mock('../dialogs/project/project-editor/project-defaults-summary', () => ({
  ProjectDefaultsSummary: () => null,
}));
vi.mock('../dialogs/project/project-editor/project-delete-blocked-note', () => ({
  ProjectDeleteBlockedNote: () => null,
}));
vi.mock('../dialogs/project/project-editor/project-delete-button', () => ({
  ProjectDeleteButton: () => null,
}));

const mutate = vi.hoisted(() => vi.fn());
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useCreateProject: () => ({ mutate: vi.fn(), isPending: false, submittedAt: 0, error: null }),
  useUpdateProject: () => ({ mutate, isPending: false, submittedAt: 0, error: null }),
  useSuspenseHosts: () => ({ data: [{ id: 'host-1', name: 'mac-studio' }], error: null }),
}));

vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useErrorMessage: () => (_error: unknown, fallback: string) => ({ message: fallback }),
}));

const project = (name = 'Wallet') =>
  new ProjectEntity('project-1', name, 'wallet', false, null, null, [], new Date(0), new Date(0));

const dialog = (shown: ProjectEntity, onClose = vi.fn()) => (
  <ProjectEditorDialog project={shown} onClose={onClose} onSaved={vi.fn()} />
);
const save = () => fireEvent.click(screen.getByText('projects.dialog.save'));

beforeEach(() => mutate.mockClear());
afterEach(cleanup);

describe('Project settings, saved', () => {
  it('leaves alone a name someone else changed while it was open', async () => {
    const { rerender } = render(dialog(project()));
    rerender(dialog(project('Wallet app')));

    fireEvent.click(screen.getByText('projects.dialog.defaults'));
    fireEvent.click(await screen.findByText('mac-studio'));
    save();

    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith({
        id: 'project-1',
        input: { defaultHostId: 'host-1' },
      }),
    );
  });

  it('closes without a request when nothing was changed', async () => {
    const onClose = vi.fn();
    render(dialog(project(), onClose));

    save();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mutate).not.toHaveBeenCalled();
  });
});
