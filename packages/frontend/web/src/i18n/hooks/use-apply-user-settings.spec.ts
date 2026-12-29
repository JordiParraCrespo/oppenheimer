import { deviceStorage } from '@oppenheimer/frontend-core';
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useApplyUserSettings } from './use-apply-user-settings';

const app = vi.hoisted(() => ({
  settings: undefined as undefined | { theme: string; locale: string },
  setTheme: vi.fn(),
  changeLanguage: vi.fn(),
}));
vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useUserSettings: () => ({ data: app.settings }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { resolvedLanguage: 'en', changeLanguage: app.changeLanguage } }),
}));
vi.mock('../lib/i18n', () => ({ LOCALE_STORAGE_KEY: 'locale' }));
vi.mock('../../theme', () => ({
  useTheme: () => ({ setTheme: app.setTheme }),
  hasStoredTheme: () => deviceStorage.getItem('theme') !== null,
}));

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  app.settings = undefined;
});

/** Breaks if a later read of the settings undoes what was picked here since. */
it('applies the saved preferences when they arrive, once', () => {
  const { rerender } = renderHook(() => useApplyUserSettings());
  expect(app.setTheme).not.toHaveBeenCalled();

  app.settings = { theme: 'dark', locale: 'es' };
  rerender();
  expect(app.setTheme.mock.calls).toEqual([['dark']]);
  expect(app.changeLanguage.mock.calls).toEqual([['es']]);

  app.settings = undefined;
  rerender();
  app.settings = { theme: 'light', locale: 'fr' };
  rerender();
  expect(app.setTheme).toHaveBeenCalledOnce();
  expect(app.changeLanguage).toHaveBeenCalledOnce();
});

it('leaves a device that chose for itself alone', () => {
  deviceStorage.setItem('theme', 'light');
  deviceStorage.setItem('locale', 'en');
  app.settings = { theme: 'dark', locale: 'es' };
  renderHook(() => useApplyUserSettings());
  expect(app.setTheme).not.toHaveBeenCalled();
  expect(app.changeLanguage).not.toHaveBeenCalled();
});
