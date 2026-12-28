import { cleanup, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useFindKey } from '../session-chat/hooks/use-find-key';

afterEach(cleanup);

function Chat({ onFind }: { onFind: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  useFindKey(root, onFind);
  return (
    <div ref={root}>
      <textarea />
    </div>
  );
}

it('takes over browser find only inside chat, including its editor', () => {
  const find = vi.fn();
  const { getByRole } = render(<Chat onFind={find} />);
  const editor = getByRole('textbox');
  const shortcut = { key: 'f', ctrlKey: true };
  expect(fireEvent.keyDown(document.body, shortcut)).toBe(true);
  editor.focus();
  expect(fireEvent.keyDown(editor, { ...shortcut, shiftKey: true })).toBe(true);
  expect(fireEvent.keyDown(editor, shortcut)).toBe(false);
  expect(find).toHaveBeenCalledTimes(1);
});
