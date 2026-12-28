import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useNavigate } from '@tanstack/react-router';
import { useRef } from 'react';

/**
 * Start the session as soon as the draft can be sent, once, when the address
 * asks for it (`?start=1`, Settings' **Open terminal**). The `start` is taken
 * off the address first, so going back to New session does not open a second
 * terminal.
 */
export function useAutoStart(requested: boolean, ready: boolean, start: () => void) {
  const navigate = useNavigate();
  // `useOncePer` forgets while the address asks for nothing or the draft cannot
  // be sent; a second session must not start when either is back.
  const started = useRef(false);

  // The address's `start` is spent the moment it acts.
  useOncePer(requested && ready ? 'start' : null, () => {
    if (started.current) return;
    started.current = true;
    navigate({
      to: '/sessions/new',
      search: (previous) => ({ ...previous, start: undefined }),
      replace: true,
    });
    start();
  });
}
