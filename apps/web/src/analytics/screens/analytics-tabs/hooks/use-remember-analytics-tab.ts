import { useEffect } from 'react';
import { rememberAnalyticsTab } from '../../../lib/analytics-tab';
import { useShownAnalyticsTab } from './use-shown-analytics-tab';

/** Remembers the Analytics tab on screen, so `/analytics` opens on it next time on this device. */
export function useRememberAnalyticsTab(): void {
  const shown = useShownAnalyticsTab();
  useEffect(() => {
    if (shown) rememberAnalyticsTab(shown);
  }, [shown]);
}
