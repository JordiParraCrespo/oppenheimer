import { withFold } from '../lib/stored-list';
import { useStoredList } from './use-stored-list';

/**
 * The ids the reader hid from a list, kept on this device under `key`, and
 * the toggles that change them: a hidden one stays hidden on the next visit.
 */
export function useHiddenIds(key: string) {
  const [hidden, setHidden] = useStoredList(key);
  return {
    hidden,
    // A shown id is out of the list, as an open group is out of the folds.
    setShown: (id: string, shown: boolean) => setHidden((current) => withFold(current, id, shown)),
    showAll: () => setHidden([]),
  };
}
