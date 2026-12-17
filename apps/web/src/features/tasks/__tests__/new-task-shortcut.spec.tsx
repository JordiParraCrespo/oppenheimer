import { cleanup, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useNewTaskShortcut } from '../hooks/use-new-task-shortcut';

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
  expect(fireEvent.keyDown(input, { key: 'n' })).toBe(true);
  expect(fireEvent.keyDown(document.body, { key: 'n', ctrlKey: true })).toBe(true);
  expect(fireEvent.keyDown(document.body, { key: 'n' })).toBe(false);
  unmount();
  expect(fireEvent.keyDown(document.body, { key: 'n' })).toBe(true);
  expect(onNew).toHaveBeenCalledTimes(1);
  dialog.remove();
  input.remove();
});
