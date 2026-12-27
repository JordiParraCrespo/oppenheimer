import type { AutomationEntity } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EditAutomation } from '../dialogs/automation-editor-dialog/edit-automation';
import { automationEntity } from './automation-entity.spec-support';

/**
 * The version a save names is the one its draft was made from. A regression
 * took it from the live read: after a refetch the old draft went out with the
 * new version, passed the API's conflict check and undid the newer save.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('@oppenheimer/frontend-core/react', () => ({ useErrorMessage: () => () => null }));

const state = vi.hoisted(() => ({
  automation: undefined as unknown,
  isFetching: false,
  mutate: vi.fn(),
}));
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSuspenseAutomation: () => ({ data: state.automation, isFetching: state.isFetching }),
}));
vi.mock('../dialogs/automation-editor-dialog/hooks/use-automation-save', () => ({
  useAutomationSave: () => ({ update: { mutate: state.mutate }, saving: false, failure: null }),
}));
vi.mock('../dialogs/automation-editor-dialog/automation-editor', () => ({
  AutomationEditor: ({
    initialDraft,
    initialTask,
    onSubmit,
  }: {
    initialDraft: unknown;
    initialTask: unknown;
    onSubmit: (draft: unknown, task: unknown) => void;
  }) => (
    <button type="button" onClick={() => onSubmit(initialDraft, initialTask)}>
      save
    </button>
  ),
}));

afterEach(cleanup);

const at = (version: number, name: string): AutomationEntity =>
  Object.assign(automationEntity(), { version, name });

const editor = () => (
  <EditAutomation
    automationId="automation-1"
    pending={<p>loading</p>}
    onClose={vi.fn()}
    onSaved={vi.fn()}
  />
);

it('saves at the version it opened on, not one read since', () => {
  state.automation = at(3, 'Nightly');
  const { rerender } = render(editor());
  state.automation = at(4, 'Renamed elsewhere');
  rerender(editor());

  fireEvent.click(screen.getByText('save'));

  expect(state.mutate).toHaveBeenCalledWith({
    id: 'automation-1',
    input: expect.objectContaining({ version: 3, name: 'Nightly' }),
  });
});

it('opens on the read on its way, not on the copy cached before it', () => {
  state.automation = at(3, 'Nightly');
  state.isFetching = true;
  const { rerender } = render(editor());
  expect(screen.getByText('loading')).toBeTruthy();
  state.automation = at(4, 'Renamed elsewhere');
  state.isFetching = false;
  rerender(editor());

  fireEvent.click(screen.getByText('save'));

  expect(state.mutate).toHaveBeenLastCalledWith({
    id: 'automation-1',
    input: expect.objectContaining({ version: 4, name: 'Renamed elsewhere' }),
  });
});
