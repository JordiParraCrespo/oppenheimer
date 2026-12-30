import { Outlet } from '@tanstack/react-router';
import { AnalyticsHeader } from './analytics-header';
import { useRememberAnalyticsTab } from './hooks/use-remember-analytics-tab';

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
