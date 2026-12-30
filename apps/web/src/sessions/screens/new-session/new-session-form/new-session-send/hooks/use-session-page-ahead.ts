import { useOncePer } from '@oppenheimer/frontend-core/react';
import { loadAhead } from '@oppenheimer/frontend-web';
import { useRouter } from '@tanstack/react-router';

/**
 * Downloads the session page's code while the task is being written. Links
 * fetch a page's code as the pointer reaches them; a start goes there by
 * itself, so without this the code is asked for only once the session exists
 * and the pane is blank until it lands. A download that fails is asked for
 * again by the navigation, which is where its error is shown, and never reloads
 * the page under a task being written (`loadAhead`).
 */
export function useSessionPageAhead() {
  const router = useRouter();
  useOncePer('session', () => {
    void loadAhead(() =>
      router.loadRouteChunk(router.routesById['/_authenticated/sessions/$sessionId']),
    );
  });
}
