import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useSyncExternalStore } from 'react';
import type { Theme, ThemePreference } from '../components/theme-provider';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** The OS appearance right now, or light where the browser will not say. */
function readSystemTheme(): Theme {
  try {
    return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function subscribeSystemTheme(onChange: () => void): () => void {
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/**
 * Resolves the account menu's choice (light, dark or "Match system") and keeps
 * `<html>` wearing the answer, where Tailwind's `dark` variant and portalled
 * dialogs and toasts read it. "Match system" follows the OS, which flips
 * under us at sunset. `public/theme-init.js` already applied the answer before
 * first paint, so mount is a no-op.
 */
export function useAppliedTheme(preference: ThemePreference): Theme {
  const system = useSyncExternalStore(subscribeSystemTheme, readSystemTheme);
  const resolved = preference === 'system' ? system : preference;

  useOncePer(resolved, () => {
    document.documentElement.classList.toggle('dark', resolved === 'dark');
    document.documentElement.classList.toggle('light', resolved === 'light');
  });

  return resolved;
}
