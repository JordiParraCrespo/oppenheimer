import { useHiddenIds } from '@oppenheimer/frontend-web';
import { HIDDEN_PROJECTS_KEY } from '../lib/hidden-projects';

/** The projects hidden from the sidebar, and the toggles that change them. */
export function useHiddenProjects() {
  return useHiddenIds(HIDDEN_PROJECTS_KEY);
}
