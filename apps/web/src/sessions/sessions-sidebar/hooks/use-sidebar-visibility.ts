import { useHiddenProjects } from './use-hidden-projects';
import { usePinnedOnly } from './use-pinned-only';
import { useShowHidden } from './use-show-hidden';

/**
 * What the reader chose to leave out of the sidebar, each kept on this device,
 * under the names the filter menu takes them by: the projects they hid
 * (`useHiddenProjects`), every project (`usePinnedOnly`), and the sessions
 * hidden by a bot, a script or themselves, unless shown (`useShowHidden`).
 * None is a filter, so clearing the filters leaves them.
 */
export function useSidebarVisibility() {
  const { hidden, setShown, showAll } = useHiddenProjects();
  const { pinnedOnly, setPinnedOnly } = usePinnedOnly();
  const { showHidden, setShowHidden } = useShowHidden();
  return {
    hidden,
    onShownChange: setShown,
    onShowAll: showAll,
    pinnedOnly,
    onPinnedOnlyChange: setPinnedOnly,
    showHidden,
    onShowHiddenChange: setShowHidden,
  };
}
