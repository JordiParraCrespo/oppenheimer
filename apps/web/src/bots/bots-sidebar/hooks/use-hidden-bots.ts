import { useHiddenIds } from '@oppenheimer/frontend-web';
import { HIDDEN_BOTS_KEY } from '../lib/hidden-bots';

/** The bots hidden from the Employees sidebar, and the toggles that change them. */
export function useHiddenBots() {
  return useHiddenIds(HIDDEN_BOTS_KEY);
}
