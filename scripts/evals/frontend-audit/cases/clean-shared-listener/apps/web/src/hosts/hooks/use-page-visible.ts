import { useGlobalEvent } from '@oppenheimer/design-system-web';
import { useState } from 'react';

/**
 * Whether the tab is in front. The hosts page pauses its heartbeat animation
 * while the tab is hidden, so a background tab costs nothing.
 */
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');

  useGlobalEvent('document', 'visibilitychange', () =>
    setVisible(document.visibilityState === 'visible'),
  );

  return visible;
}
