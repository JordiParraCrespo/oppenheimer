import { useConnectGoogleCalendar } from '@oppenheimer/frontend-consumer/react';
import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useRef } from 'react';

/**
 * Hands Google's redirect to the API once, on arrival: the code and state
 * Google put on the address are single-use, so a second POST would only fail.
 * `sent` holds for as long as the screen does, whatever the address says next.
 */
export function useGoogleReturn(params: { code?: string; state?: string; error?: string }) {
  const connect = useConnectGoogleCalendar();
  const sent = useRef(false);
  const { code, state, error } = params;
  useOncePer(!error && code && state ? state : null, () => {
    if (sent.current || !code || !state) return;
    sent.current = true;
    connect.mutate({ code, state });
  });
  return connect;
}
