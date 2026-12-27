import { useOncePer } from '@oppenheimer/frontend-core/react';
import { rememberAnalyticsTab } from '../../../lib/analytics-tab';
import { useShownAnalyticsTab } from './use-shown-analytics-tab';

/** Remembers the Analytics tab on screen, so `/analytics` opens on it next time on this device. */
export function useRememberAnalyticsTab(): void {
  const shown = useShownAnalyticsTab();
  useOncePer(shown, () => {
    if (shown) rememberAnalyticsTab(shown);
  });
}
