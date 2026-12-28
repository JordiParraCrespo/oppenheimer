import { useMatchRoute } from '@tanstack/react-router';
import { ANALYTICS_TABS, type AnalyticsTab } from '../../../lib/analytics-search';

/** The Analytics tab on screen, if the address names one. */
export function useShownAnalyticsTab(): AnalyticsTab | undefined {
  const matchRoute = useMatchRoute();
  return ANALYTICS_TABS.find((tab) => matchRoute({ to: `/analytics/${tab}`, fuzzy: true }));
}
