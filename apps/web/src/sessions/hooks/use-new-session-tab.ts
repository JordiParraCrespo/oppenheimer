import { useStoredList } from '@oppenheimer/frontend-web';
import { useEffect } from 'react';
import { NEW_SESSION_TAB_KEY } from '../lib/open-tabs';

/**
 * The New session tab this device keeps (`NEW_SESSION_TAB_KEY`): open while
 * New session is on screen (`here`), and after, until `close`.
 */
export function useNewSessionTab(here = false) {
  const [stored, setStored] = useStoredList(NEW_SESSION_TAB_KEY);
  // Keeps the tab open on this device (localStorage) once New session is reached.
  useEffect(() => {
    if (here) setStored(['open']);
  }, [here, setStored]);
  return { open: here || stored.length > 0, close: () => setStored([]) };
}
