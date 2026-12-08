import { createFileRoute, redirect } from '@tanstack/react-router';
import { lastAnalyticsTab } from '@/features/analytics/lib/analytics-tab';

/** `/analytics` opens the tab the reader used last on this device, AI the first time, keeping the range. */
export const Route = createFileRoute('/_authenticated/analytics/')({
  beforeLoad: ({ search }) => {
    throw redirect({ to: `/analytics/${lastAnalyticsTab()}`, search, replace: true });
  },
});
