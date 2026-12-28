import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type ThemePreference, ThemeProvider, useTheme } from './theme-provider';

/**
 * `<html>` wears the theme in force, since dialogs and toasts are drawn
 * outside the provider. Breaks if the OS turning dark is missed, or if it
 * argues with a theme the reader picked.
 */

const os = { dark: false, listeners: new Set<(event: { matches: boolean }) => void>() };

beforeEach(() => {
  os.dark = false;
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return os.dark;
    },
    addEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
      os.listeners.add(listener),
    removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
      os.listeners.delete(listener),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  document.documentElement.className = '';
});

function Choices() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <>
      <output>{resolvedTheme}</output>
      {(['light', 'dark', 'system'] satisfies ThemePreference[]).map((theme) => (
        <button key={theme} type="button" onClick={() => setTheme(theme)}>
          {theme}
        </button>
      ))}
    </>
  );
}

const worn = () => {
  const { classList } = document.documentElement;
  expect(classList.contains('dark')).toBe(!classList.contains('light'));
  expect(classList.contains(screen.getByRole('status').textContent ?? '')).toBe(true);
  return screen.getByRole('status').textContent;
};
const pick = (theme: ThemePreference) =>
  act(() => screen.getByRole('button', { name: theme }).click());
const turn = (dark: boolean) =>
  act(() => {
    os.dark = dark;
    for (const listener of os.listeners) listener({ matches: dark });
  });

it('follows the OS until a theme is picked, and again once Match system is', () => {
  const view = render(
    <ThemeProvider>
      <Choices />
    </ThemeProvider>,
  );
  expect(worn()).toBe('light');
  turn(true);
  expect(worn()).toBe('dark');
  pick('light');
  expect(worn()).toBe('light');
  turn(false);
  turn(true);
  expect(worn()).toBe('light');
  pick('system');
  expect(worn()).toBe('dark');

  view.unmount();
  expect(os.listeners.size).toBe(0);
});
