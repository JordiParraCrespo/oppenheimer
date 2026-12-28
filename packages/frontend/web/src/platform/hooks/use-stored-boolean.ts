import { accountStorage } from '@oppenheimer/frontend-core';
import { useCallback, useState } from 'react';

/** Anything unreadable, or storage switched off, is false. */
function storedBoolean(key: string): boolean {
  try {
    return accountStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

/**
 * A boolean kept on this device under `key`: a toggle that outlives a reload.
 * Private browsing or a full quota keep it until the page reloads.
 */
export function useStoredBoolean(key: string) {
  const [value, setValue] = useState(() => storedBoolean(key));

  const store = useCallback(
    (next: boolean) => {
      setValue(next);
      try {
        accountStorage.setItem(key, String(next));
      } catch {}
    },
    [key],
  );

  return [value, store] as const;
}
