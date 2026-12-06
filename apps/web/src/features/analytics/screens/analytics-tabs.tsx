import { Outlet } from '@tanstack/react-router';
import { useRememberAnalyticsTab } from '../hooks/use-remember-analytics-tab';
import { AnalyticsHeader } from '../sections/analytics-header';

/**
 * Analytics: one header for every tab (the title, the shared range and the
 * tabs), then the tab's page. The tab shown is remembered on this device, so
 * `/analytics` opens where the reader left it.
 */
export function AnalyticsTabsScreen() {
  useRememberAnalyticsTab();
  return (
    <>
      <AnalyticsHeader />
      <Outlet />
    </>
  );
}
