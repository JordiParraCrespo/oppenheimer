import { createFileRoute, redirect } from '@tanstack/react-router';
import { readySearchSchema } from '@/organizations/lib/onboarding-search';
import { OnboardingReadyScreen } from '@/organizations/screens/onboarding-ready/onboarding-ready';

/**
 * The walk's landing. The search is what the steps produced — the
 * installation and host ids, absent for a skipped step — and `walk`; a visit
 * without `walk` is bounced to the console before the page mounts
 * (`organizations/lib/first-run.ts`).
 */
export const Route = createFileRoute('/_auth/onboarding/ready')({
  validateSearch: readySearchSchema,
  beforeLoad: ({ search }) => {
    if (!search.walk) throw redirect({ to: '/', replace: true });
  },
  component: ReadyStep,
});

function ReadyStep() {
  const { installation, host } = Route.useSearch();

  return <OnboardingReadyScreen installationId={installation} hostId={host} />;
}
