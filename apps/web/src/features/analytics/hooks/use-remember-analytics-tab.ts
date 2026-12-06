import { useMatchRoute } from '@tanstack/react-router';
import { useEffect } from 'react';
import { ANALYTICS_TABS } from '../lib/analytics-search';
import { rememberAnalyticsTab } from '../lib/analytics-tab';

/** Remembers the Analytics tab on screen, so `/analytics` opens on it next time on this device. */
export function useRememberAnalyticsTab(): void {
  const matchRoute = useMatchRoute();
  const shown = ANALYTICS_TABS.find((tab) => matchRoute({ to: `/analytics/${tab}` }));
  useEffect(() => {
    if (shown) rememberAnalyticsTab(shown);
  }, [shown]);
}
