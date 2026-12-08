import { createFileRoute } from '@tanstack/react-router';
import { analyticsToolsSearchSchema } from '@/features/analytics/lib/analytics-search';
import { AnalyticsToolsScreen } from '@/features/analytics/screens/analytics-tools';

/**
 * The AI tab's Tools page: calls and failures per tool and MCP server over the
 * range; `?page=` is the page of its list of every tool.
 */
export const Route = createFileRoute('/_authenticated/analytics/ai/tools')({
  validateSearch: analyticsToolsSearchSchema,
  component: AnalyticsToolsScreen,
});
