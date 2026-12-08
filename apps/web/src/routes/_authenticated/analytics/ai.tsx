import { createFileRoute, Outlet } from '@tanstack/react-router';

/**
 * Analytics' AI tab: what the AI costs, over four pages under this path
 * (Overview, Models, Tools, Limits), each keeping the shared range.
 */
export const Route = createFileRoute('/_authenticated/analytics/ai')({
  component: Outlet,
});
