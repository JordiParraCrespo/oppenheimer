import { ConfirmDialog } from '@oppenheimer/frontend-web';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useNewTaskShortcut } from '../screens/board/hooks/use-new-task-shortcut';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

afterEach(cleanup);

it('leaves n to fields and dialogs and opens a task with bare n only', () => {
  const onNew = vi.fn();
  const { unmount } = renderHook(() => useNewTaskShortcut(onNew));
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  const button = dialog.appendChild(document.createElement('button'));
  const input = document.createElement('input');
  document.body.append(dialog, input);
  expect(fireEvent.keyDown(button, { key: 'n' })).toBe(true);
  dialog.remove();
  expect(fireEvent.keyDown(input, { key: 'n' })).toBe(true);
  expect(fireEvent.keyDown(document.body, { key: 'n', ctrlKey: true })).toBe(true);
  expect(fireEvent.keyDown(document.body, { key: 'n' })).toBe(false);
  unmount();
  expect(fireEvent.keyDown(document.body, { key: 'n' })).toBe(true);
  expect(onNew).toHaveBeenCalledTimes(1);
  input.remove();
});

/** The board's shape: the shortcut stays mounted while a confirmation opens over it. */
function Board({
  onNew,
  confirming,
  pending = false,
}: {
  onNew: () => void;
  confirming: boolean;
  pending?: boolean;
}) {
  useNewTaskShortcut(onNew);
  return confirming ? (
    <ConfirmDialog
      title="Delete 2 tasks?"
      description="Their sessions stay."
      confirmLabel="Delete tasks"
      pending={pending}
      onClose={() => {}}
    />
  ) : null;
}

it('leaves n to a delete confirmation, and takes it back once that closes', () => {
  // The confirmation is an alertdialog; a regression excluded only role=dialog.
  const onNew = vi.fn();
  const { rerender } = render(<Board onNew={onNew} confirming />);
  fireEvent.keyDown(screen.getByRole('button', { name: 'common.cancel' }), { key: 'n' });
  expect(onNew).not.toHaveBeenCalled();

  // Deleting disables both buttons, which drops the focus, and the key, to the body.
  rerender(<Board onNew={onNew} confirming pending />);
  fireEvent.keyDown(document.body, { key: 'n' });
  expect(onNew).not.toHaveBeenCalled();

  rerender(<Board onNew={onNew} confirming={false} />);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  fireEvent.keyDown(document.body, { key: 'n' });
  expect(onNew).toHaveBeenCalledTimes(1);
});
