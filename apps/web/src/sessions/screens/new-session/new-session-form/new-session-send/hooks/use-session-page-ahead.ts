import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useRouter } from '@tanstack/react-router';

/**
 * Downloads the session page's code while the task is being written. Links
 * fetch a page's code as the pointer reaches them; a start goes there by
 * itself, so without this the code is asked for only once the session exists
 * and the pane is blank until it lands. A download that fails is asked for
 * again by the navigation, which is where its error is shown. In a tab
 * older than a deploy it fails as the form opens, and the page reloads
 * (`reloadOnStaleBuild`) then rather than with a task written in it.
 */
export function useSessionPageAhead() {
  const router = useRouter();
  useOncePer('session', () => {
    router
      .loadRouteChunk(router.routesById['/_authenticated/sessions/$sessionId'])
      ?.catch(() => {});
  });
}
