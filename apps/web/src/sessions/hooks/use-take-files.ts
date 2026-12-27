import { useLatest, useSubscription } from '@oppenheimer/frontend-core/react';
import type { FileHandOff } from '../lib/file-hand-off';

/**
 * A composer's end of a `FileHandOff`: take the files its pane catches while
 * mounted. The outside system is the pane's drop target and paste listener,
 * registered after render; it hands files to the latest `receive`. No
 * hand-off, nothing to take.
 */
export function useTakeFiles(
  handOff: FileHandOff | null | undefined,
  receive: (files: File[]) => void,
) {
  const latest = useLatest(receive);
  useSubscription(handOff, () => handOff?.register((files) => latest.current(files)));
}
