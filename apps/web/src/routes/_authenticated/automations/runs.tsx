import { createFileRoute } from '@tanstack/react-router';
import { RunsOverviewScreen } from '@/automations/screens/runs-overview';
import { runsSearchSchema } from '@/automations/tables/runs-table/runs-search';

export const Route = createFileRoute('/_authenticated/automations/runs')({
  validateSearch: runsSearchSchema,
  component: RunsOverviewScreen,
});
