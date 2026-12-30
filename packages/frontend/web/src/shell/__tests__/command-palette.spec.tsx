import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CommandPalette } from '../components/command-palette';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../hooks/use-authorized-nav', () => ({ useAuthorizedNav: () => [] }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('opens with Control+K and closes with Meta+K from the palette search field', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const change = vi.fn();
  const { getByRole, rerender } = render(<CommandPalette open={false} onOpenChange={change} />);
  expect(fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })).toBe(false);
  rerender(<CommandPalette open onOpenChange={change} />);
  expect(fireEvent.keyDown(getByRole('combobox'), { key: 'k', metaKey: true })).toBe(false);
  expect(change.mock.calls).toEqual([[true], [false]]);
});
