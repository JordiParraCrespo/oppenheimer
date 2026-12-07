import { createFileRoute } from '@tanstack/react-router';
import { AnalyticsToolsScreen } from '@/features/analytics/screens/analytics-tools';

/** The AI tab's Tools page: calls and failures per tool and MCP server over the range. */
export const Route = createFileRoute('/_authenticated/analytics/ai/tools')({
  component: AnalyticsToolsScreen,
});
