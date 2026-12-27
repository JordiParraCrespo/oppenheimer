import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useStoredList } from '@oppenheimer/frontend-web';
import { NEW_SESSION_TAB_KEY } from '../lib/open-tabs';

/**
 * The New session tab this device keeps (`NEW_SESSION_TAB_KEY`): open while
 * New session is on screen (`here`), and after, until `close`.
 */
export function useNewSessionTab(here = false) {
  const [stored, setStored] = useStoredList(NEW_SESSION_TAB_KEY);
  // Keeps the tab open on this device (localStorage) once New session is reached.
  useOncePer(here ? NEW_SESSION_TAB_KEY : null, () => setStored(['open']));
  return { open: here || stored.length > 0, close: () => setStored([]) };
}
