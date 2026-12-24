import { createFileRoute } from '@tanstack/react-router';
import { AutomationScreen } from '@/automations/screens/automation/automation';
import { runsSearchSchema } from '@/automations/tables/runs-table/lib/runs-search';

export const Route = createFileRoute('/_authenticated/automations/$automationId')({
  validateSearch: runsSearchSchema,
  component: AutomationRoute,
});

function AutomationRoute() {
  const { automationId } = Route.useParams();
  // Keyed, so moving between two automations starts the page afresh.
  return <AutomationScreen key={automationId} automationId={automationId} />;
}
