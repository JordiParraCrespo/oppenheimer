import type { AutomationEntity } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EditAutomation } from '../sections/edit-automation';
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

const state = vi.hoisted(() => ({ automation: undefined as unknown, mutate: vi.fn() }));
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSuspenseAutomation: () => ({ data: state.automation }),
}));
vi.mock('../hooks/use-automation-save', () => ({
  useAutomationSave: () => ({ update: { mutate: state.mutate }, saving: false, failure: null }),
}));
vi.mock('../sections/automation-editor', () => ({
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

it('saves at the version it opened on, not one read since', () => {
  const editor = () => (
    <EditAutomation automationId="automation-1" onClose={vi.fn()} onSaved={vi.fn()} />
  );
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
