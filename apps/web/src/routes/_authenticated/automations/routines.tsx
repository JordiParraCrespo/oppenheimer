import { createFileRoute } from '@tanstack/react-router';
import { routinesSearchSchema } from '@/automations/lib/routines-search';
import { RoutinesOverviewScreen } from '@/automations/screens/routines-overview';

export const Route = createFileRoute('/_authenticated/automations/routines')({
  validateSearch: routinesSearchSchema,
  component: RoutinesOverviewScreen,
});
