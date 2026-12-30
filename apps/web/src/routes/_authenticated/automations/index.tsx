import { createFileRoute } from '@tanstack/react-router';
import { automationsSearchSchema } from '@/automations/lib/automations-search';
import { AutomationsOverviewScreen } from '@/automations/screens/automations-overview';

export const Route = createFileRoute('/_authenticated/automations/')({
  validateSearch: automationsSearchSchema,
  component: AutomationsOverviewScreen,
});
